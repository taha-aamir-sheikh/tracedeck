import { mergeSpans, spanTotal, type Span } from "./spans.js";
import type {
  Call,
  FileSummary,
  HiddenSecret,
  LimitHit,
  Prompt,
  SessionError,
} from "./summary.js";
import { addTokens, contextTokens, NO_TOKENS, type Tokens } from "./tokens.js";

interface SessionParts {
  readonly id: string;
  readonly project: string;
  readonly repoRoot: string | null;
  readonly cwd: string | null;
  readonly spans: readonly Span[];
  readonly calls: readonly Call[];
  readonly prompts: readonly Prompt[];
  readonly errors: readonly SessionError[];
  readonly limits: readonly LimitHit[];
  readonly secrets: readonly HiddenSecret[];
  readonly filesTouched: readonly string[];
  /** The main log and those of subagents. */
  readonly logs: readonly FileSummary[];
}

export interface Session extends SessionParts {
  readonly startedAt: number;
  readonly endedAt: number;
  /** The one measure of duration: breaks over `IDLE_MS` and parallel subagents add nothing. */
  readonly activeMs: number;
  /** Active time of the whole session, also if this is only the part since some moment. */
  readonly totalActiveMs: number;
  /** Whether the session began before the part that this holds. */
  readonly partial: boolean;
  readonly models: readonly string[];
  readonly toolCalls: number;
  readonly tokens: Tokens;
  readonly peakContextTokens: number;
}

/** A log without a single dated row has no activity to show, so it gives null. */
function toSession(
  parts: SessionParts,
  whole?: Pick<Session, "activeMs" | "startedAt">,
): Session | null {
  const first = parts.spans[0];
  const last = parts.spans.at(-1);
  if (!first || !last) return null;
  const activeMs = spanTotal(parts.spans);
  return {
    ...parts,
    startedAt: first[0],
    endedAt: last[1],
    activeMs,
    totalActiveMs: whole?.activeMs ?? activeMs,
    partial: whole !== undefined && whole.startedAt < first[0],
    models: [...new Set(parts.calls.map((call) => call.model))],
    toolCalls: parts.calls.reduce((total, call) => total + call.toolCalls, 0),
    tokens: parts.calls.reduce(
      (total, call) => addTokens(total, call.tokens),
      NO_TOKENS,
    ),
    peakContextTokens: parts.calls.reduce(
      (peak, call) => Math.max(peak, contextTokens(call.tokens)),
      0,
    ),
  };
}

/** Windows paths ignore case, so "C:\App" and "c:\app" are one folder. */
const pathKey = (path: string): string =>
  /^[a-z]:/i.test(path) ? path.replaceAll("\\", "/").toLowerCase() : path;

const segments = (path: string): string[] =>
  path.split(/[\\/]+/).filter(Boolean);

/** Used only when a log names no working folder: "C--work-my-app" becomes "work-my-app". */
const readableFolder = (folder: string): string =>
  folder.replace(/^(?:[a-z]--|-)/i, "") || folder;

interface Place {
  readonly repoRoot: string | null;
  readonly cwd: string | null;
  readonly path: string;
}

/** The repo where most rows were logged, or the starting folder if most were outside any repo. */
function placeOf(
  files: readonly FileSummary[],
  repoRootOf: (cwd: string) => string | null,
): Place {
  const rows = new Map<string | null, number>();
  for (const [cwd, count] of files.flatMap((file) => file.cwds)) {
    const root = repoRootOf(cwd);
    rows.set(root, (rows.get(root) ?? 0) + count);
  }
  const repoRoot = [...rows].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const cwd = files.find((file) => file.cwds.length > 0)?.cwds[0]?.[0] ?? null;
  return {
    repoRoot,
    cwd,
    path: repoRoot ?? cwd ?? readableFolder(files[0]?.folder ?? "unknown"),
  };
}

/** Names each path by its last folder, adding the parent folder when two would clash. */
function projectNames(paths: readonly string[]): Map<string, string> {
  const byKey = new Map(paths.map((path) => [pathKey(path), segments(path)]));
  const nameOf = (parts: readonly string[]): string => parts.at(-1) ?? "/";
  const uses = new Map<string, number>();
  for (const parts of byKey.values())
    uses.set(nameOf(parts), (uses.get(nameOf(parts)) ?? 0) + 1);
  return new Map(
    [...byKey].map(([key, parts]) => {
      const clash = (uses.get(nameOf(parts)) ?? 0) > 1;
      return [key, clash ? parts.slice(-2).join("/") : nameOf(parts)];
    }),
  );
}

function takeNew<T extends { readonly id: string }>(
  items: readonly T[],
  seen: Set<string>,
): T[] {
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

const byTime = (
  a: { readonly at: number },
  b: { readonly at: number },
): number => a.at - b.at;

/**
 * Joins subagent logs to their session and groups sessions into projects. Resumed
 * sessions copy old rows into a new file, so each reply and prompt is counted once.
 */
export function buildSessions(
  files: readonly FileSummary[],
  repoRootOf: (cwd: string) => string | null,
): Session[] {
  const grouped = new Map<string, FileSummary[]>();
  for (const file of files) {
    const group = grouped.get(file.sessionId);
    if (group) group.push(file);
    else grouped.set(file.sessionId, [file]);
  }
  const drafts = [...grouped]
    .map(([id, group]) => ({
      id,
      group,
      place: placeOf(group, repoRootOf),
      spans: mergeSpans(group.flatMap((file) => file.spans)),
    }))
    .sort((a, b) => (a.spans[0]?.[0] ?? 0) - (b.spans[0]?.[0] ?? 0));
  const names = projectNames(drafts.map(({ place }) => place.path));
  const seen = new Set<string>();
  return drafts.flatMap(({ id, group, place, spans }) => {
    const unseen = <T extends { readonly id: string; readonly at: number }>(
      pick: (file: FileSummary) => readonly T[],
    ): T[] => takeNew(group.flatMap(pick), seen).sort(byTime);
    const session = toSession({
      id,
      project: names.get(pathKey(place.path)) ?? place.path,
      repoRoot: place.repoRoot,
      cwd: place.cwd,
      spans,
      calls: unseen((file) => file.calls),
      prompts: unseen((file) => file.prompts),
      errors: unseen((file) => file.errors),
      limits: group.flatMap((file) => file.limits).sort(byTime),
      secrets: unseen((file) => file.secrets),
      filesTouched: [...new Set(group.flatMap((file) => file.filesTouched))],
      logs: group,
    });
    return session ?? [];
  });
}

/** Keeps only activity from `since` on. `filesTouched` has no times, so it stays whole. */
export function sessionsSince(
  sessions: readonly Session[],
  since: number,
): Session[] {
  const recent = <T extends { readonly at: number }>(
    items: readonly T[],
  ): T[] => items.filter((item) => item.at >= since);
  return sessions.flatMap((session) => {
    const trimmed = toSession(
      {
        ...session,
        spans: session.spans.flatMap(([start, end]): Span[] =>
          end < since ? [] : [[Math.max(start, since), end]],
        ),
        calls: recent(session.calls),
        prompts: recent(session.prompts),
        errors: recent(session.errors),
        limits: recent(session.limits),
        secrets: recent(session.secrets),
      },
      session,
    );
    return trimmed ?? [];
  });
}
