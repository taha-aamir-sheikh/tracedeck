import { join } from "node:path";
import { buildSessions, sessionsSince } from "@tracedeck/core";
import { HELP, readOptions, type Command, type Options } from "./args.js";
import { readCache, writeCache } from "./cache.js";
import { loadPlan } from "./config.js";
import { clean, safeJson } from "./format.js";
import { loadLogs, type LoadedLogs, type OnProgress } from "./logs.js";
import { findRepoRoot } from "./repo.js";
import type { Report, ReportInput } from "./report.js";
import { sessionsReport } from "./sessionsReport.js";
import { summaryReport } from "./summaryReport.js";
import { windowsReport } from "./windowsReport.js";

export interface Environment {
  readonly home: string;
  readonly now: number;
  readonly timeZone: string;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly showProgress: boolean;
}

const REPORTS: Readonly<Record<Command, (input: ReportInput) => Report>> = {
  summary: summaryReport,
  sessions: sessionsReport,
  windows: windowsReport,
};

const DAY = 86_400_000;
/** Below this size reading takes under a second, so a progress line would only flicker. */
const PROGRESS_FROM_BYTES = 50_000_000;

export function progressLine(err: (text: string) => void): OnProgress {
  const gigabytes = (bytes: number): string => (bytes / 1e9).toFixed(1);
  let shown = -1;
  return (done, total) => {
    const percent = Math.floor((done / total) * 100);
    if (total < PROGRESS_FROM_BYTES || percent === shown) return;
    shown = percent;
    err(
      `\rReading logs: ${percent}% (${gigabytes(done)} of ${gigabytes(total)} GB)`,
    );
    if (done === total) err("\r\u001b[K");
  };
}

/** Asks for each folder's repo once, because thousands of rows share a few folders. */
function cachedRepoRoot(): (cwd: string) => string | null {
  const roots = new Map<string, string | null>();
  return (cwd) => {
    const known = roots.get(cwd);
    if (known !== undefined) return known;
    const root = findRepoRoot(cwd);
    roots.set(cwd, root);
    return root;
  };
}

/** Runs one command and returns the exit code. */
export async function run(
  args: readonly string[],
  env: Environment,
): Promise<number> {
  const warn = (message: string): void => {
    env.err(`${clean(message)}\n`);
  };
  let options: Options | null;
  try {
    options = readOptions(args);
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    warn('Run "tracedeck --help" to see the commands.');
    return 2;
  }
  if (!options) {
    env.out(HELP);
    return 0;
  }

  const projects = join(env.home, ".claude", "projects");
  const cachePath = join(env.home, ".tracedeck", "cache.json");
  const plan = await loadPlan(
    join(env.home, ".tracedeck", "config.json"),
    warn,
  );
  const onProgress = env.showProgress ? progressLine(env.err) : () => undefined;
  let logs: LoadedLogs;
  try {
    logs = await loadLogs(projects, await readCache(cachePath), onProgress);
  } catch {
    warn(`No Claude Code logs found in ${projects}.`);
    return 1;
  }
  if (logs.changed) {
    await writeCache(cachePath, logs.cache).catch(() => {
      warn(
        "Could not save the cache, so the next run will read the logs again.",
      );
    });
  }
  if (logs.unreadable > 0)
    warn(
      `Skipped ${logs.unreadable} log files or folders that could not be read.`,
    );

  const everything = buildSessions(logs.summaries, cachedRepoRoot());
  const wanted = options.project?.toLowerCase() ?? "";
  const selected = everything.filter(({ project }) =>
    project.toLowerCase().includes(wanted),
  );
  const since = env.now - options.days * DAY;
  const recent = sessionsSince(selected, since);
  const { now, timeZone } = env;
  const input = {
    options,
    plan,
    everything,
    selected,
    recent,
    since,
    now,
    timeZone,
  };
  const report = REPORTS[options.command](input);
  env.out(options.json ? safeJson(report.json) : report.lines.join("\n"));
  return 0;
}
