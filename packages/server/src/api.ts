import { join } from "node:path";
import {
  dailyData,
  planLimits,
  PRICING,
  projectsData,
  redact,
  redactDeep,
  replaySteps,
  reportQuery,
  secretsData,
  sessionData,
  sessionsData,
  stepsStart,
  summaryData,
  windowsData,
  type ReplayStep,
  type ReportQuery,
  type SecretFinding,
  type SecretPlace,
  type Session,
  type SessionData,
} from "@tracedeck/core";
import type { Config } from "./config.js";
import type { Dismissal } from "./dismissals.js";
import { readBytes } from "./logs.js";
import type { PromptReader } from "./prompts.js";
import { isRunning } from "./running.js";
import type { LogStore } from "./store.js";

export class BadRequest extends Error {}

export interface ApiSource {
  readonly store: LogStore;
  readonly prompts: PromptReader;
  readonly now: number;
  readonly timeZone: string;
  readonly csrf: string;
  /** Says that nobody waits for the answer any more. */
  readonly gone: AbortSignal;
}

export interface SessionRow extends SessionData {
  /** The first sentence of the first prompt. */
  readonly title: string | null;
  /** Its place among all sessions, oldest first. */
  readonly number: number;
  readonly running: boolean;
}

export interface SessionList {
  readonly coverage: string;
  readonly plan: string | null;
  /** Newest first. */
  readonly sessions: readonly SessionRow[];
}

export interface SessionReplay extends SessionRow {
  readonly steps: readonly ReplayStep[];
  /** When the session was active, to show a step's time without the breaks before it. */
  readonly spans: Session["spans"];
  /** Larger than the number of `steps` if those are only the first ones. */
  readonly totalSteps: number;
}

export interface ConfigReply extends Config {
  /** USD per month. */
  readonly planPrices: Readonly<Record<string, number>>;
  /** Has to be sent back with every change. */
  readonly csrf: string;
}

export interface SecretReport extends Omit<SecretFinding, "places" | "print"> {
  /** A salted hash that names it for a dismissal, and tells nothing about the secret. */
  readonly id: string;
  readonly dismissed: Dismissal | null;
  readonly places: readonly (SecretPlace & { readonly path: string })[];
}

interface Report {
  readonly defaultDays: number;
  readonly read: (
    query: ReportQuery,
    source: ApiSource,
    search: string,
  ) => unknown;
}

export const CONFIG_PATH = "/api/config";
export const DISMISS_PATH = "/api/dismissals";
const MAX_DAYS = 3650;
/** Enough to fill the first screen, and found within the first megabytes of a log. */
const FIRST_STEPS = 200;
const SESSION_PATH = /^\/api\/sessions\/([^/]+)$/;

type RowSource = Pick<ApiSource, "prompts" | "now"> & {
  readonly store: Pick<LogStore, "sessions">;
};

async function rowOf(
  { prompts, now, store }: RowSource,
  session: SessionData,
): Promise<SessionRow> {
  const title = await prompts.title(session.id);
  return {
    ...session,
    title,
    number: store.sessions.findIndex(({ id }) => id === session.id) + 1,
    running: isRunning(Date.parse(session.endedAt), now),
  };
}

export async function listSessions(
  query: ReportQuery,
  source: RowSource,
  search = "",
): Promise<SessionList> {
  const data = sessionsData(query);
  const rows: SessionRow[] = [];
  for (const session of data.sessions) rows.push(await rowOf(source, session));
  // Searches redacted data only, so a search cannot confirm a hidden secret.
  const safe = redactDeep(rows) as SessionRow[];
  const wanted = search.trim().toLowerCase();
  const sessions = safe.filter(
    ({ id, title, project, cwd, models, filesTouched }) =>
      [id, title ?? "", project, cwd ?? "", ...models, ...filesTouched].some(
        (text) => text.toLowerCase().includes(wanted),
      ),
  );
  return { ...data, sessions };
}

const listSecrets = (
  query: ReportQuery,
  { store }: ApiSource,
): SecretReport[] =>
  secretsData(query).map(({ print, ...finding }) => {
    const id = store.dismissals.idOf(finding.type, print);
    const dismissed = store.dismissals.get(id);
    // Short secrets share one finding per type, so a new one must not stay hidden.
    const isNewer =
      print === "" && dismissed && finding.lastSeen > dismissed.at;
    return {
      ...finding,
      id,
      dismissed: isNewer ? null : dismissed,
      places: finding.places.map((place) => ({
        ...place,
        path: join(store.projects, ...place.file.split("/")),
      })),
    };
  });

const REPORTS: ReadonlyMap<string, Report> = new Map<string, Report>([
  ["/api/summary", { defaultDays: 30, read: summaryData }],
  ["/api/projects", { defaultDays: 30, read: projectsData }],
  ["/api/windows", { defaultDays: 7, read: windowsData }],
  ["/api/daily", { defaultDays: 30, read: dailyData }],
  ["/api/limits", { defaultDays: 14, read: planLimits }],
  ["/api/secrets", { defaultDays: MAX_DAYS, read: listSecrets }],
  ["/api/sessions", { defaultDays: 7, read: listSessions }],
]);

function readDays(text: string | null, fallback: number): number | "today" {
  if (text === "today") return text;
  const days = text === null ? fallback : Number(text);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)
    throw new BadRequest(
      `days must be "today" or a whole number from 1 to ${MAX_DAYS}.`,
    );
  return days;
}

async function readSession(
  source: ApiSource,
  id: string,
  onlyStart: boolean,
): Promise<SessionReplay | null> {
  const { store } = source;
  const session = store.sessions.find((known) => known.id === id);
  if (!session) return null;
  const { until, total } = stepsStart(session.logs, FIRST_STEPS);
  const last = onlyStart && until !== null ? until : Infinity;
  const logs = store
    .logsOf(id)
    .filter(({ summary }) => (summary.steps[0]?.[0] ?? 0) <= last);
  const steps = await replaySteps(
    logs.map(({ path, offset }) =>
      readBytes(path, 0, offset, { signal: source.gone }),
    ),
    last,
  );
  return {
    ...(await rowOf(source, sessionData(session))),
    spans: session.spans,
    steps,
    totalSteps: last === Infinity ? steps.length : total,
  };
}

/** The first screen of a replay, which the other answers let go first. */
export const isFirstScreen = (params: URLSearchParams): boolean =>
  params.get("part") === "start";

/** Answers an API path, or returns null if there is nothing at that path. */
export async function readApi(
  source: ApiSource,
  path: string,
  params: URLSearchParams,
): Promise<unknown> {
  const { store, now, timeZone } = source;
  const sessionId = SESSION_PATH.exec(path)?.[1];
  if (sessionId !== undefined)
    return readSession(source, sessionId, isFirstScreen(params));
  if (path === CONFIG_PATH)
    return {
      ...store.config,
      planPrices: PRICING.plans,
      csrf: source.csrf,
    } satisfies ConfigReply;
  const report = REPORTS.get(path);
  if (!report) return null;
  // The page only knows redacted names, and "shop" must not also match "shop-api".
  const wanted = params.get("project");
  const query = reportQuery(store.sessions, {
    days: readDays(params.get("days"), report.defaultDays),
    matchesProject: (project) => !wanted || redact(project) === wanted,
    plan: store.plan,
    now,
    timeZone,
  });
  return report.read(query, source, params.get("q") ?? "");
}
