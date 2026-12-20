import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FileSummary } from "@tracedeck/core";
import { writePrivateFile } from "./privateFile.js";

/** Raise this whenever `FileSummary`, or the way it is filled in, changes. */
export const CACHE_VERSION = 1;

export interface CacheEntry {
  readonly size: number;
  readonly mtimeMs: number;
  /** Where the next read starts: just after the last complete row. */
  readonly offset: number;
  /** Hash of the bytes before `offset`, to notice a log that was rewritten. */
  readonly tailHash: string;
  readonly summary: FileSummary;
}

/** Entries by log path, relative to the projects folder. */
export type Cache = ReadonlyMap<string, CacheEntry>;

export const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");

const header = (body: string): string => `${CACHE_VERSION} ${sha256(body)}`;

/** A missing, damaged or older cache counts as empty, so everything is read again. */
export async function readCache(path: string): Promise<Cache> {
  try {
    const text = await readFile(path, "utf8");
    const split = text.indexOf("\n");
    const body = text.slice(split + 1);
    if (split === -1 || text.slice(0, split) !== header(body)) return new Map();
    return new Map(JSON.parse(body) as [string, CacheEntry][]);
  } catch {
    return new Map();
  }
}

export async function writeCache(path: string, cache: Cache): Promise<void> {
  const body = JSON.stringify([...cache]);
  await writePrivateFile(path, `${header(body)}\n${body}`);
}
