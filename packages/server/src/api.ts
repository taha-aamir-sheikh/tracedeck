import {
  limitsData,
  projectsData,
  redactDeep,
  replaySteps,
  reportQuery,
  sessionsData,
  summaryData,
  windowsData,
  type ReportQuery,
  type SessionsData,
} from "@tracedeck/core";
import { readBytes } from "./logs.js";
import type { LogStore } from "./store.js";

export class BadRequest extends Error {}

interface Report {
  readonly defaultDays: number;
  readonly read: (query: ReportQuery, search: string) => unknown;
}

const MAX_DAYS = 3650;
const SESSION_PATH = /^\/api\/sessions\/([^/]+)$/;

/** Searches redacted data only, so a search cannot confirm a hidden secret. */
function searchSessions(query: ReportQuery, search: string): unknown {
  const data = redactDeep(sessionsData(query)) as SessionsData;
  const wanted = search.toLowerCase();
  const sessions = data.sessions.filter(
    ({ id, project, cwd, models, filesTouched }) =>
      [id, project, cwd ?? "", ...models, ...filesTouched].some((text) =>
        text.toLowerCase().includes(wanted),
      ),
  );
  return { ...data, sessions };
}

const REPORTS: ReadonlyMap<string, Report> = new Map([
  ["/api/summary", { defaultDays: 30, read: summaryData }],
  ["/api/projects", { defaultDays: 30, read: projectsData }],
  ["/api/windows", { defaultDays: 7, read: windowsData }],
  ["/api/limits", { defaultDays: 30, read: limitsData }],
  ["/api/sessions", { defaultDays: 7, read: searchSessions }],
]);

function readDays(text: string | null, fallback: number): number {
  const days = text === null ? fallback : Number(text);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)
    throw new BadRequest(`days must be a whole number from 1 to ${MAX_DAYS}.`);
  return days;
}

async function readSession(store: LogStore, id: string): Promise<unknown> {
  const session = store.sessions.find((known) => known.id === id);
  if (!session) return null;
  const { project } = session;
  const steps = await replaySteps(
    store.logsOf(id).map(({ path, offset }) => readBytes(path, 0, offset)),
  );
  return { id, project, steps };
}

/** Answers an API path, or returns null if there is nothing at that path. */
export async function readApi(
  store: LogStore,
  path: string,
  params: URLSearchParams,
  clock: { readonly now: number; readonly timeZone: string },
): Promise<unknown> {
  const sessionId = SESSION_PATH.exec(path)?.[1];
  if (sessionId !== undefined) return readSession(store, sessionId);
  const report = REPORTS.get(path);
  if (!report) return null;
  const query = reportQuery(store.sessions, {
    days: readDays(params.get("days"), report.defaultDays),
    project: params.get("project"),
    plan: store.plan,
    ...clock,
  });
  return report.read(query, params.get("q") ?? "");
}
