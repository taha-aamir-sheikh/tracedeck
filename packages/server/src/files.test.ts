import { rmSync, symlinkSync, truncateSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MONDAY, promptRow, toLog } from "@tracedeck/core/fixtures";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { readBytes } from "./logs.js";
import { LogStore } from "./store.js";
import { startHarness } from "./testing/harness.js";

const IS_WINDOWS = process.platform === "win32";

let home: string;
let folder: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-files-"));
  folder = join(home, ".claude", "projects", "-work-shop");
  await mkdir(folder, { recursive: true });
});
afterEach(() => rm(home, { recursive: true, force: true }));

const big = (id: string): Uint8Array =>
  toLog([
    promptRow(`${id}-1`, MONDAY, "hi"),
    promptRow(`${id}-2`, MONDAY, "x".repeat(3_000_000)),
    promptRow(`${id}-3`, MONDAY, "bye"),
  ]);
const open = (onProgress: () => void = () => undefined) =>
  LogStore.open({ home, onProgress, warn: () => undefined });

describe("logs that change while they are read", () => {
  test.each([
    [
      "deleted",
      (path: string) => {
        rmSync(path, { force: true });
      },
    ],
    [
      "emptied",
      (path: string) => {
        truncateSync(path, 0);
      },
    ],
  ])("a log that is %s does not stop the others", async (_name, change) => {
    const path = join(folder, "a.jsonl");
    await writeFile(path, big("a"));
    await writeFile(join(folder, "b.jsonl"), big("b"));
    let changed = false;
    const store = await open(() => {
      if (changed) return;
      changed = true;
      change(path);
    });
    expect(changed).toBe(true);
    expect(store?.sessions.map(({ id }) => id)).toContain("b");
  });

  test("a replay of a log that is gone is an error without details", async () => {
    const { get, log, home: other } = await startHarness(big("a"));
    expect((await get("/api/sessions/session-1")).status).toBe(200);
    await rm(log);
    const { status, body } = await get("/api/sessions/session-1");
    expect(status).toBeGreaterThanOrEqual(400);
    expect(body).not.toContain(other);
    expect(body).not.toMatch(/ENOENT|\.jsonl/);
  });

  test.skipIf(IS_WINDOWS)(
    "a log swapped for a link is not followed",
    async () => {
      const outside = join(home, "outside.txt");
      await writeFile(outside, "private");
      const path = join(folder, "a.jsonl");
      symlinkSync(outside, path);
      const read = async (): Promise<void> => {
        for await (const chunk of readBytes(path, 0, 7))
          throw new Error(`read ${chunk.length} bytes`);
      };
      await expect(read()).rejects.toThrow("ELOOP");
      expect((await open())?.sessions).toEqual([]);
    },
  );

  test.skipIf(IS_WINDOWS || process.getuid?.() === 0)(
    "a log that may not be read is counted, and the others are shown",
    async () => {
      const path = join(folder, "a.jsonl");
      await writeFile(path, big("a"));
      await writeFile(join(folder, "b.jsonl"), big("b"));
      await chmod(path, 0);
      const store = await open();
      expect(store?.unreadable).toBe(1);
      expect(store?.sessions).toHaveLength(1);
    },
  );
});
