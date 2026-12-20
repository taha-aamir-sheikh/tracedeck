import { plainLine, redact, redactDeep, reportQuery } from "@tracedeck/core";
import { LogStore, projectsFolder, type OnProgress } from "@tracedeck/server";
import { HELP, readOptions, type Command } from "./args.js";
import { exportData } from "./exportData.js";
import { safeJson } from "./format.js";
import type { Report, ReportInput } from "./report.js";
import { openAgain, serve } from "./serve.js";
import { sessionsReport } from "./sessionsReport.js";
import { summaryReport } from "./summaryReport.js";
import { VERSION } from "./version.js";
import { windowsReport } from "./windowsReport.js";

export interface Environment {
  readonly home: string;
  /** Where Claude Code keeps its files, if that is not `.claude` in the home folder. */
  readonly claudeFolder?: string | undefined;
  readonly now: () => number;
  readonly timeZone: string;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly showProgress: boolean;
  /** Opens a private link file and returns whether the browser could be started. */
  readonly openBrowser: (file: string) => Promise<boolean>;
  /** Resolves when the user asks the program to stop. */
  readonly stopped: () => Promise<void>;
}

const REPORTS: Readonly<Record<Command, (input: ReportInput) => Report>> = {
  summary: summaryReport,
  sessions: sessionsReport,
  windows: windowsReport,
};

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

/** Runs one command and returns the exit code. */
export async function run(
  args: readonly string[],
  env: Environment,
): Promise<number> {
  const warn = (message: string): void => {
    env.err(`${plainLine(message)}\n`);
  };
  let options: ReturnType<typeof readOptions>;
  try {
    options = readOptions(args);
  } catch (error) {
    warn(error instanceof Error ? error.message : String(error));
    warn('Run "tracedeck --help" to see the commands.');
    return 2;
  }
  if (options === "help" || options === "version") {
    env.out(options === "help" ? HELP : VERSION);
    return 0;
  }
  if (options.command === "open") return openAgain(options, env);

  const onProgress = env.showProgress ? progressLine(env.err) : () => undefined;
  const { home, claudeFolder } = env;
  const store = await LogStore.open({ home, claudeFolder, onProgress, warn });
  if (!store) {
    warn(`No Claude Code logs found in ${projectsFolder(home, claudeFolder)}.`);
    return 1;
  }
  await store.save().catch(() => {
    warn("Could not save the cache, so the next run will read the logs again.");
  });
  if (store.unreadable > 0)
    warn(
      `Skipped ${store.unreadable} log files or folders that could not be read.`,
    );
  if (options.command === "serve") return serve(options, store, env);

  const { plan } = store;
  const { days } = options;
  const wanted = options.project?.toLowerCase() ?? "";
  const matchesProject = (project: string): boolean =>
    project.toLowerCase().includes(wanted);
  const { timeZone } = env;
  const filter = { days, matchesProject, plan, now: env.now(), timeZone };
  const query = reportQuery(store.sessions, filter);
  if (options.command === "export") {
    try {
      await exportData(options, query, store, env);
      return 0;
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error));
      return 1;
    }
  }
  const report = REPORTS[options.command]({ ...query, options, plan });
  env.out(
    options.json
      ? safeJson(redactDeep(report.json))
      : redact(report.lines.join("\n")),
  );
  return 0;
}
