import { realpath, writeFile } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import {
  dailyData,
  projectsData,
  reportQuery,
  type ReportQuery,
} from "@tracedeck/core";
import {
  dailyRows,
  sessionRows,
  toCsv,
  toJson,
  type ExportRow,
} from "@tracedeck/core/export";
import { maskNames } from "@tracedeck/core/mask";
import { listSessions, promptReader, type LogStore } from "@tracedeck/server";
import type { ExportOptions } from "./args.js";
import type { Environment } from "./run.js";

/** Masks the names of every project, also of those that are not exported. */
function maskOf(query: ReportQuery) {
  const { everything, plan, now, timeZone } = query;
  const all = reportQuery(everything, {
    days: 3650,
    matchesProject: () => true,
    plan,
    now,
    timeZone,
  });
  return maskNames(projectsData(all));
}

async function rowsOf(
  { daily, hideNames }: ExportOptions,
  query: ReportQuery,
  store: LogStore,
): Promise<ExportRow[]> {
  if (daily) return dailyRows(dailyData(query));
  const prompts = promptReader(store);
  const { sessions } = await listSessions(query, {
    prompts,
    now: query.now,
    store,
  });
  return sessionRows(sessions, hideNames ? maskOf(query) : undefined);
}

const isInside = (folder: string, path: string): boolean => {
  const way = relative(folder, path);
  return (
    way === "" ||
    (way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way))
  );
};

/** Writes only new files, and nothing in Claude Code's own folder. */
async function writeNewFile(
  out: string,
  claudeFolders: readonly string[],
  text: string,
): Promise<string> {
  const wanted = resolve(out);
  const folder = await realpath(dirname(wanted)).catch(() => {
    throw new Error(`There is no folder ${dirname(wanted)}.`);
  });
  for (const claude of claudeFolders)
    if (isInside(await realpath(claude).catch(() => claude), folder))
      throw new Error("TraceDeck never writes in Claude Code's folder.");
  const path = join(folder, basename(wanted));
  try {
    await writeFile(path, text, { flag: "wx", mode: 0o600 });
  } catch (error) {
    const exists =
      error instanceof Error && "code" in error && error.code === "EEXIST";
    throw new Error(
      exists
        ? `${path} already exists. Choose another name.`
        : `Could not write ${path}.`,
    );
  }
  return path;
}

export async function exportData(
  options: ExportOptions,
  query: ReportQuery,
  store: LogStore,
  env: Environment,
): Promise<void> {
  const rows = await rowsOf(options, query, store);
  const text = options.format === "csv" ? toCsv(rows) : toJson(rows);
  if (options.out === null) {
    env.out(text.trimEnd());
    return;
  }
  const claudeFolders = [join(env.home, ".claude"), dirname(store.projects)];
  const path = await writeNewFile(options.out, claudeFolders, text);
  env.err(`Wrote ${rows.length} rows to ${path}\n`);
}
