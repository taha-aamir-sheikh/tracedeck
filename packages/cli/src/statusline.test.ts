import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { statusPath } from "@tracedeck/server/status";
import { savedStatusPath, statusLine, statusLineSetup } from "./statusline.js";

/** Local times, because the status line shows the clock of this computer. */
const NOW = new Date(2026, 0, 5, 14, 0).getTime();
const RESETS = new Date(2026, 0, 5, 17, 30).getTime();

/** The shape that Claude Code's documentation gives, with made-up values. */
const INPUT = {
  session_id: "abc123",
  transcript_path: "/path/to/transcript.jsonl",
  model: { id: "claude-opus-5-5", display_name: "Opus" },
  cost: { total_cost_usd: 22.9571, total_duration_ms: 45_000 },
  context_window: { context_window_size: 200_000, used_percentage: 41.6 },
  rate_limits: {
    five_hour: { used_percentage: 56.8, resets_at: RESETS / 1000 },
    seven_day: { used_percentage: 41.2, resets_at: RESETS / 1000 },
  },
};
const SAVED = {
  savedAt: NOW - 60_000,
  windowEnd: RESETS,
  windowShare: 0.318,
};

const line = (input: unknown, saved: unknown = null): string =>
  statusLine(JSON.stringify(input), JSON.stringify(saved), NOW);

describe("the line", () => {
  test("shows the window, its reset, the context and the value", () => {
    expect(line(INPUT, SAVED)).toBe(
      "TraceDeck · window 57% · resets 5:30 pm · ctx 42% · ≈$22.96",
    );
  });

  test("uses what TraceDeck saved when Claude Code gives no limits", () => {
    const input = { ...INPUT, rate_limits: undefined };
    expect(line(input, SAVED)).toBe(
      "TraceDeck · window ≈32% · resets 5:30 pm · ctx 42% · ≈$22.96",
    );
    const old = { ...SAVED, savedAt: NOW - 11 * 60_000 };
    const over = { ...SAVED, windowEnd: NOW - 1 };
    for (const saved of [old, over, null])
      expect(line(input, saved)).toBe("TraceDeck · ctx 42% · ≈$22.96");
  });

  test("leaves out what is not known yet", () => {
    expect(line({ ...INPUT, context_window: { used_percentage: null } })).toBe(
      "TraceDeck · window 57% · resets 5:30 pm · ≈$22.96",
    );
    const past = { five_hour: { used_percentage: 90, resets_at: 1 } };
    expect(line({ rate_limits: past })).toBe("TraceDeck");
  });

  test.each(["", "{", "null", "[]", "7", '{"cost":"x","rate_limits":[1]}'])(
    "falls back to its name for the input %j",
    (input) => {
      expect(statusLine(input, "{broken", NOW)).toBe("TraceDeck");
    },
  );

  test("never repeats text from its input", () => {
    const evil = "\u001b[31mevil";
    const input = { cost: { total_cost_usd: evil }, session_name: evil };
    expect(line(input, { windowEnd: evil })).toBe("TraceDeck");
  });
});

test("the example output in docs is what the code prints", async () => {
  const path = "../../../docs/screenshots/statusline.txt";
  const examples = await readFile(join(import.meta.dirname, path), "utf8");
  const { rate_limits, ...rest } = INPUT;
  for (const printed of [line({ rate_limits, ...rest }), line(rest, SAVED)])
    expect(examples).toContain(`\n  ${printed}\n`);
  expect(examples).toContain(`\n  ${line(rest)}\n`);
});

test("reads the file that the server writes", () => {
  expect(savedStatusPath("/home/x")).toBe(statusPath("/home/x"));
});

test("the setup prints a snippet with a path that works in every shell", () => {
  const text = statusLineSetup("C:\\Program Files\\tracedeck\\main.js");
  expect(text).toContain("~/.claude/settings.json");
  const snippet = /\{[\s\S]*\}/.exec(text)?.[0] ?? "";
  expect(JSON.parse(snippet)).toEqual({
    statusLine: {
      type: "command",
      command: 'node "C:/Program Files/tracedeck/main.js" statusline',
    },
  });
  expect(statusLineSetup("/home/x/.npm/_npx/1/main.js")).toContain(
    "npm install -g tracedeck",
  );
});

describe("as a program", () => {
  const MAIN = join(import.meta.dirname, "..", "dist", "main.js");
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "tracedeck-line-"));
  });
  afterEach(() => rm(home, { recursive: true, force: true }));

  const start = (
    args: readonly string[],
    input: string,
  ): Promise<{ code: number | null; out: string; err: string; ms: number }> =>
    new Promise((resolve, reject) => {
      const began = performance.now();
      const env = { ...process.env, HOME: home, USERPROFILE: home };
      const child = spawn(process.execPath, args, { env });
      let out = "";
      let err = "";
      child.stdout.on("data", (data: Buffer) => (out += data.toString()));
      child.stderr.on("data", (data: Buffer) => (err += data.toString()));
      child.on("error", reject);
      child.on("close", (code) => {
        resolve({ code, out, err, ms: performance.now() - began });
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    });

  test("works without a cache, logs or input, and creates nothing", async () => {
    for (const input of ["", "{broken", JSON.stringify({ cost: 1 })])
      expect(await start([MAIN, "statusline"], input)).toMatchObject({
        code: 0,
        out: "TraceDeck\n",
        err: "",
      });
    expect(await readdir(home)).toEqual([]);
  });

  test("takes less than 100 ms, also with a large cache", async () => {
    const folder = join(home, ".tracedeck");
    await mkdir(folder);
    await writeFile(join(folder, "cache.json"), "x".repeat(50_000_000));
    await writeFile(join(folder, "status.json"), JSON.stringify(SAVED));
    const later = { ...INPUT.rate_limits.five_hour, resets_at: 4e9 };
    const input = JSON.stringify({
      ...INPUT,
      rate_limits: { five_hour: later },
    });
    const ran: number[] = [];
    const bare: number[] = [];
    for (let round = 0; round < 7; round += 1) {
      const result = await start([MAIN, "statusline"], input);
      expect(result.out).toMatch(/^TraceDeck · window 57% · resets .* ctx 42%/);
      ran.push(result.ms);
      bare.push((await start(["-e", "0"], "")).ms);
    }
    const best = Math.min(...ran);
    const own = best - Math.min(...bare);
    console.info(
      `Status line: ${Math.round(best)} ms, of which ${Math.round(own)} ms are not the start of Node`,
    );
    expect(own).toBeLessThan(50);
    // On a busy or slow machine Node alone can take 100 ms to start.
    if (best - own < 50) expect(best).toBeLessThan(100);
  });
});
