import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { budget, MONDAY, toLog, toolRow } from "@tracedeck/core/fixtures";
import { expect, onTestFinished, test } from "vitest";
import { urgentFirst } from "./firstScreen.js";
import { readBytes } from "./logs.js";
import { startHarness } from "./testing/harness.js";

const longLog = (steps: number) =>
  toLog(
    Array.from({ length: steps }, (_row, index) =>
      toolRow(`r${index}`, MONDAY + index * 60_000, `t${index}`, "Bash", {
        command: `echo ${index} ${"x".repeat(500)}`,
      }),
    ),
  );

test("the first screen of 13,000 steps comes in less than 1 second", async () => {
  const { get } = await startHarness(longLog(13_000));
  const began = performance.now();
  const { body } = await get("/api/sessions/session-1?part=start");
  expect(performance.now() - began).toBeLessThan(budget(1000));
  expect(JSON.parse(body)).toMatchObject({ totalSteps: 13_000 });
});

test("the first screen of a replay is ready before anything asked after it starts", async () => {
  const inOrder = urgentFirst();
  const done: string[] = [];
  const task = (name: string, ms: number) => async () => {
    done.push(`${name} starts`);
    await setTimeout(ms);
    done.push(`${name} ends`);
  };
  await Promise.all([
    inOrder(true, task("first screen", 20)),
    inOrder(false, task("summary", 0)),
  ]);
  expect(done).toEqual([
    "first screen starts",
    "first screen ends",
    "summary starts",
    "summary ends",
  ]);
});

test("other answers still come when the first screen fails", async () => {
  const { get } = await startHarness("");
  const [missing, summary] = await Promise.all([
    get("/api/sessions/none?part=start"),
    get("/api/summary"),
  ]);
  expect([missing.status, summary.status]).toEqual([404, 200]);
});

test("reading a log stops once nobody waits for it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "tracedeck-read-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, "log.jsonl");
  const size = 20_000_000;
  await writeFile(path, "x".repeat(size));
  const gone = new AbortController();
  let read = 0;
  const reading = (async () => {
    for await (const { length } of readBytes(path, 0, size, {
      signal: gone.signal,
    })) {
      read += length;
      gone.abort();
    }
  })();
  await expect(reading).rejects.toThrow("aborted");
  expect(read).toBeLessThan(size / 2);
});
