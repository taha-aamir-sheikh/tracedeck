import { constants, createReadStream } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { emptySummary, summarize, type FileSummary } from "@tracedeck/core";
import { sha256, type Cache, type CacheEntry } from "./cache.js";

const CHUNK_BYTES = 1024 * 1024;
const TAIL_BYTES = 1024;
/** Fails if the file became a link since it was listed. Windows has no such flag. */
const READ_ONLY =
  constants.O_RDONLY |
  ((constants as Partial<typeof constants>).O_NOFOLLOW ?? 0);

interface LogFile {
  readonly path: string;
  /** Path inside the projects folder: project/session.jsonl or project/session/subagents/x.jsonl. */
  readonly key: string;
  readonly size: number;
  readonly mtimeMs: number;
}

export interface LoadedLogs {
  readonly cache: Cache;
  readonly summaries: readonly FileSummary[];
  readonly unreadable: number;
  readonly changed: boolean;
}

export type OnProgress = (done: number, total: number) => void;

/**
 * Lists log files folder by folder. Links are never entered, so one cannot lead outside.
 * (Node's own recursive `readdir` does enter linked folders.)
 */
async function findLogs(
  projects: string,
): Promise<{ files: LogFile[]; unreadable: number }> {
  const files: LogFile[] = [];
  let unreadable = 0;
  const visit = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      const key = relative(projects, path).split(sep).join("/");
      const isLog =
        entry.isFile() && key.includes("/") && key.endsWith(".jsonl");
      try {
        if (entry.isDirectory()) await visit(path);
        if (!isLog) continue;
        const { size, mtimeMs } = await lstat(path);
        files.push({ path, key, size, mtimeMs });
      } catch {
        unreadable += 1;
      }
    }
  };
  await visit(projects);
  return { files: files.sort((a, b) => (a.key < b.key ? -1 : 1)), unreadable };
}

async function hashTail(path: string, offset: number): Promise<string> {
  const start = Math.max(0, offset - TAIL_BYTES);
  const buffer = Buffer.alloc(offset - start);
  const file = await open(path, READ_ONLY);
  try {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
    return sha256(buffer.subarray(0, bytesRead));
  } finally {
    await file.close();
  }
}

/** Claude Code only ever adds rows, so a log that grew needs just its new part read. */
async function canResume(file: LogFile, entry: CacheEntry): Promise<boolean> {
  return (
    file.size > entry.size &&
    (await hashTail(file.path, entry.offset)) === entry.tailHash
  );
}

function newSummary(key: string): FileSummary {
  const [folder = "", session = ""] = key.split("/");
  return emptySummary(session.replace(/\.jsonl$/, ""), folder, key);
}

/** Reads a file from `start` up to, but not including, `end`. */
export async function* readBytes(
  path: string,
  start: number,
  end: number,
  options: {
    readonly onBytes?: (count: number) => void;
    /** Stops reading, with an error. */
    readonly signal?: AbortSignal;
  } = {},
): AsyncGenerator<Uint8Array> {
  if (start >= end) return;
  const stream = createReadStream(path, {
    flags: READ_ONLY as unknown as string,
    start,
    end: end - 1,
    highWaterMark: CHUNK_BYTES,
    signal: options.signal,
  });
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    options.onBytes?.(chunk.length);
    yield chunk;
  }
}

/** Reads every log, reusing the cache for the parts that were read before. */
export async function loadLogs(
  projects: string,
  cache: Cache,
  onProgress: OnProgress,
): Promise<LoadedLogs> {
  const found = await findLogs(projects);
  let { unreadable } = found;
  const next = new Map<string, CacheEntry>();
  const stale: { file: LogFile; from: CacheEntry | null }[] = [];
  for (const file of found.files) {
    const entry = cache.get(file.key);
    if (entry?.size === file.size && entry.mtimeMs === file.mtimeMs) {
      next.set(file.key, entry);
      continue;
    }
    const resume = entry
      ? await canResume(file, entry).catch(() => false)
      : false;
    stale.push({ file, from: entry && resume ? entry : null });
  }

  const total = stale.reduce(
    (sum, { file, from }) => sum + file.size - (from?.offset ?? 0),
    0,
  );
  let done = 0;
  let updated = 0;
  for (const { file, from } of stale) {
    const start = from?.offset ?? 0;
    const chunks = readBytes(file.path, start, file.size, {
      onBytes: (count) => {
        done += count;
        onProgress(done, total);
      },
    });
    try {
      const { summary, consumed } = await summarize(
        from?.summary ?? newSummary(file.key),
        chunks,
      );
      const offset = start + consumed;
      const tailHash = await hashTail(file.path, offset);
      next.set(file.key, {
        size: file.size,
        mtimeMs: file.mtimeMs,
        offset,
        tailHash,
        summary,
      });
      updated += 1;
    } catch {
      unreadable += 1;
    }
  }
  return {
    cache: next,
    summaries: [...next.values()].map((entry) => entry.summary),
    unreadable,
    changed: updated > 0 || next.size !== cache.size,
  };
}
