import { join } from "node:path";
import { buildSessions, type Session } from "@tracedeck/core";
import { readCache, writeCache, type CacheEntry } from "./cache.js";
import { loadPlan, type Plan } from "./config.js";
import { loadLogs, type LoadedLogs, type OnProgress } from "./logs.js";
import { cachedRepoRoot } from "./repo.js";

export interface StoreOptions {
  readonly home: string;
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

/** Holds everything read from the logs, and reads only what is new on each refresh. */
export class LogStore {
  readonly projects: string;
  readonly plan: Plan;
  readonly unreadable: number;
  readonly #cachePath: string;
  readonly #repoRootOf = cachedRepoRoot();
  #logs: LoadedLogs;
  #sessions: readonly Session[];
  #savedAt = Date.now();
  #unsaved: boolean;

  private constructor(
    projects: string,
    cachePath: string,
    plan: Plan,
    logs: LoadedLogs,
  ) {
    this.projects = projects;
    this.plan = plan;
    this.unreadable = logs.unreadable;
    this.#cachePath = cachePath;
    this.#logs = logs;
    this.#unsaved = logs.changed;
    this.#sessions = buildSessions(logs.summaries, this.#repoRootOf);
  }

  /** Returns null when there is no logs folder. */
  static async open(options: StoreOptions): Promise<LogStore | null> {
    const { home, onProgress, warn } = options;
    const projects = join(home, ".claude", "projects");
    const cachePath = join(home, ".tracedeck", "cache.json");
    const plan = await loadPlan(join(home, ".tracedeck", "config.json"), warn);
    try {
      const cache = await readCache(cachePath);
      const logs = await loadLogs(projects, cache, onProgress);
      return new LogStore(projects, cachePath, plan, logs);
    } catch {
      return null;
    }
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
    if (!this.#unsaved) return;
    this.#savedAt = Date.now();
    await writeCache(this.#cachePath, this.#logs.cache);
    this.#unsaved = false;
  }
}
