import {
  limitsData,
  projectsData,
  redact,
  redactDeep,
  replaySteps,
  reportQuery,
  sessionsData,
  summaryData,
  windowsData,
  type ReplayStep,
  type ReportQuery,
  type SessionData,
} from "@tracedeck/core";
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
}

export interface SessionRow extends SessionData {
  /** The first prompt, shortened. */
  readonly title: string | null;
  readonly running: boolean;
}

export interface SessionList {
  readonly coverage: string;
  readonly plan: string;
  /** Newest first. */
  readonly sessions: readonly SessionRow[];
}

export interface SessionReplay {
  readonly id: string;
  readonly project: string;
  readonly title: string | null;
  readonly steps: readonly ReplayStep[];
}

interface Report {
  readonly defaultDays: number;
  readonly read: (
    query: ReportQuery,
    source: ApiSource,
    search: string,
  ) => unknown;
}

const MAX_DAYS = 3650;
const SESSION_PATH = /^\/api\/sessions\/([^/]+)$/;

async function listSessions(
  query: ReportQuery,
  { prompts, now }: ApiSource,
  search: string,
): Promise<SessionList> {
  const data = sessionsData(query);
  const rows: SessionRow[] = [];
  for (const session of data.sessions) {
    const title = await prompts.first(session.id);
    const running = isRunning(Date.parse(session.endedAt), now);
    rows.push({ ...session, title, running });
  }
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

const REPORTS: ReadonlyMap<string, Report> = new Map<string, Report>([
  ["/api/summary", { defaultDays: 30, read: summaryData }],
  ["/api/projects", { defaultDays: 30, read: projectsData }],
  ["/api/windows", { defaultDays: 7, read: windowsData }],
  ["/api/limits", { defaultDays: 30, read: limitsData }],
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
  { store, prompts }: ApiSource,
  id: string,
): Promise<SessionReplay | null> {
  const session = store.sessions.find((known) => known.id === id);
  if (!session) return null;
  const { project } = session;
  const steps = await replaySteps(
    store.logsOf(id).map(({ path, offset }) => readBytes(path, 0, offset)),
  );
  return { id, project, title: await prompts.first(id), steps };
}

/** Answers an API path, or returns null if there is nothing at that path. */
export async function readApi(
  source: ApiSource,
  path: string,
  params: URLSearchParams,
): Promise<unknown> {
  const { store, now, timeZone } = source;
  const sessionId = SESSION_PATH.exec(path)?.[1];
  if (sessionId !== undefined) return readSession(source, sessionId);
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
