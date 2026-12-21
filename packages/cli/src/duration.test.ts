import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { HOUR, MONDAY, OVERNIGHT } from "@tracedeck/core/fixtures";
import { LogStore } from "@tracedeck/server";
import { afterEach, beforeEach, expect, test } from "vitest";
import { duration } from "./format.js";
import { run } from "./run.js";
import { savedStatusPath, statusLine } from "./statusline.js";

const MORNING = MONDAY + 10 * HOUR;

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-duration-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const writeLogs = async (morning: number): Promise<void> => {
  for (const [name, log] of Object.entries(
    OVERNIGHT.logs(morning, "/work/shop"),
  )) {
    const path = join(home, ".claude", "projects", "-work-shop", name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, log);
  }
};

const tracedeck = async (...args: string[]): Promise<string> => {
  let out = "";
  await run(args, {
    home,
    // One day back from here is after the evening and before the morning.
    now: () => MORNING + 12 * HOUR,
    timeZone: "UTC",
    out: (text) => (out += `${text}\n`),
    err: () => undefined,
    showProgress: false,
    openBrowser: () => Promise.resolve(true),
    stopped: () => Promise.resolve(),
  });
  return out;
};

test("an export has the active time of the period and of the whole session", async () => {
  await writeLogs(MORNING);
  const rows = async (days: string): Promise<unknown> =>
    JSON.parse(await tracedeck("export", "--format", "json", "--days", days));
  expect(await rows("1")).toMatchObject([
    { active_in_period: 13, active_total: 33, prompts: 1 },
  ]);
  expect(await rows("7")).toMatchObject([
    { active_in_period: 33, active_total: 33, prompts: 2 },
  ]);
  expect(await tracedeck("sessions", "--days", "1")).toMatch(/ 13m +1 /);
});

test("the status line shows the same active time", async () => {
  await writeLogs(Date.now() - HOUR);
  const store = await LogStore.open({
    home,
    onProgress: () => undefined,
    warn: () => undefined,
  });
  await store?.save();
  const saved = await readFile(savedStatusPath(home), "utf8");
  const input = (id: string): string => JSON.stringify({ session_id: id });
  expect(statusLine(input(OVERNIGHT.id), saved, Date.now())).toBe(
    "TraceDeck · active 33m",
  );
  for (const id of ["unknown", "__proto__", "toString"])
    expect(statusLine(input(id), saved, Date.now())).toBe("TraceDeck");
  expect(statusLine(input(OVERNIGHT.id), saved, Date.now() + 11 * 60_000)).toBe(
    "TraceDeck",
  );
});

test("a short time reads as in the dashboard", () => {
  expect([0, 59_999, 60_000, 3_660_000].map(duration)).toEqual([
    "<1m",
    "<1m",
    "1m",
    "1h 1m",
  ]);
});
