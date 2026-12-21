import { join, resolve } from "node:path";
import {
  buildSessions,
  planLimits,
  reportQuery,
  type Session,
} from "@tracedeck/core";
import { readCache, writeCache, type CacheEntry } from "./cache.js";
import { loadConfig, saveConfig, type Config, type Plan } from "./config.js";
import { Dismissals } from "./dismissals.js";
import { loadLogs, type LoadedLogs, type OnProgress } from "./logs.js";
import { makePrivateFolder, writePrivateFile } from "./privateFile.js";
import { cachedRepoRoot } from "./repo.js";
import { statusPath, type SavedStatus } from "./status.js";

export interface StoreOptions {
  readonly home: string;
  /** Claude Code's own folder, if it was moved with CLAUDE_CONFIG_DIR. */
  readonly claudeFolder?: string | undefined;
  readonly onProgress: OnProgress;
  readonly warn: (message: string) => void;
}

/** One log file of a session, up to its last complete row. */
export interface SessionLog {
  readonly path: string;
  readonly offset: number;
  readonly isSubagent: boolean;
  readonly summary: CacheEntry["summary"];
}

const SAVE_EVERY_MS = 60_000;
const DAY_MS = 86_400_000;

export const projectsFolder = (home: string, claudeFolder?: string): string =>
  join(
    claudeFolder ? resolve(claudeFolder) : join(home, ".claude"),
    "projects",
  );

const pathsIn = ({ home, claudeFolder }: StoreOptions) => ({
  projects: projectsFolder(home, claudeFolder),
  own: join(home, ".tracedeck"),
  cache: join(home, ".tracedeck", "cache.json"),
  config: join(home, ".tracedeck", "config.json"),
  dismissals: join(home, ".tracedeck", "dismissed.json"),
  status: statusPath(home),
});

/** Holds everything read from the logs, and reads only what is new on each refresh. */
export class LogStore {
  readonly projects: string;
  readonly unreadable: number;
  readonly dismissals: Dismissals;
  readonly #configPath: string;
  readonly #cachePath: string;
  readonly #statusPath: string;
  readonly #repoRootOf = cachedRepoRoot();
  #config: Config;
  #logs: LoadedLogs;
  #sessions: readonly Session[];
  #savedAt = Date.now();
  #unsaved: boolean;

  private constructor(
    paths: ReturnType<typeof pathsIn>,
    config: Config,
    dismissals: Dismissals,
    logs: LoadedLogs,
  ) {
    this.projects = paths.projects;
    this.unreadable = logs.unreadable;
    this.dismissals = dismissals;
    this.#configPath = paths.config;
    this.#cachePath = paths.cache;
    this.#statusPath = paths.status;
    this.#config = config;
    this.#logs = logs;
    this.#unsaved = logs.changed;
    this.#sessions = buildSessions(logs.summaries, this.#repoRootOf);
  }

  /** Returns null when there is no logs folder. */
  static async open(options: StoreOptions): Promise<LogStore | null> {
    const { onProgress, warn } = options;
    const paths = pathsIn(options);
    let logs: LoadedLogs;
    try {
      const cache = await readCache(paths.cache);
      logs = await loadLogs(paths.projects, cache, onProgress);
    } catch {
      // Without logs, nothing is created in the home folder.
      return null;
    }
    await makePrivateFolder(paths.own).catch(() => {
      warn(`Could not make ${paths.own} private to you.`);
    });
    const config = await loadConfig(paths.config, warn);
    const dismissals = await Dismissals.open(paths.dismissals, warn);
    return new LogStore(paths, config, dismissals, logs);
  }

  get config(): Config {
    return this.#config;
  }

  get plan(): Plan | null {
    return this.#config.plan;
  }

  /** The only setting a page can change. Nothing changes if the file cannot be written. */
  async setConfig(config: Config): Promise<void> {
    await saveConfig(this.#configPath, config);
    this.#config = config;
  }

  get sessions(): readonly Session[] {
    return this.#sessions;
  }

  logsOf(sessionId: string): SessionLog[] {
    return [...this.#logs.cache]
      .filter(([, { summary }]) => summary.sessionId === sessionId)
      .map(([key, { offset, summary }]) => ({
        path: join(this.projects, ...key.split("/")),
        offset,
        isSubagent: key.split("/").length > 2,
        summary,
      }));
  }

  /** Reads new log rows and returns whether there were any. */
  async refresh(): Promise<boolean> {
    const logs = await loadLogs(
      this.projects,
      this.#logs.cache,
      () => undefined,
    );
    if (!logs.changed) return false;
    this.#logs = logs;
    this.#sessions = buildSessions(logs.summaries, this.#repoRootOf);
    this.#unsaved = true;
    if (Date.now() - this.#savedAt > SAVE_EVERY_MS)
      await this.save().catch(() => undefined);
    return true;
  }

  async save(): Promise<void> {
    await this.#saveStatus(Date.now());
    if (!this.#unsaved) return;
    this.#savedAt = Date.now();
    await writeCache(this.#cachePath, this.#logs.cache);
    this.#unsaved = false;
  }

  async #saveStatus(now: number): Promise<void> {
    const { openWindow, fiveHour } = planLimits(
      reportQuery(this.#sessions, {
        days: 1,
        matchesProject: () => true,
        plan: this.plan,
        now,
        timeZone: "UTC",
      }),
    );
    const window =
      openWindow && fiveHour.usualUsd !== null
        ? {
            windowEnd: Date.parse(openWindow.end),
            windowShare: openWindow.usedUsd / fiveHour.usualUsd,
          }
        : {};
    const status: SavedStatus = {
      ...window,
      savedAt: now,
      activeMs: Object.fromEntries(
        this.#sessions
          .filter(({ endedAt }) => endedAt >= now - DAY_MS)
          .map(({ id, activeMs }) => [id, activeMs]),
      ),
    };
    await writePrivateFile(this.#statusPath, JSON.stringify(status));
  }
}
