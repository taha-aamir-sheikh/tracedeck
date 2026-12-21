#!/usr/bin/env node
// Checks TraceDeck's token totals against the raw logs, counted here without any TraceDeck code.
// Prints only session ids and numbers, never log content.
//
//   node scripts/verify-totals.mjs [--claude <folder>] [session-id ...]
//
// Without ids it checks the 3 sessions with the most replies. Exits 1 if any total differs by more than 0.5%.
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const MAX_DIFF = 0.005;
const METRICS = [
  ["input_tokens", "input_tokens"],
  ["output_tokens", "output_tokens"],
  ["cache_write_tokens", "cache_creation_input_tokens"],
  ["cache_read_tokens", "cache_read_input_tokens"],
];

const args = process.argv.slice(2);
const flag = args.indexOf("--claude");
const claude =
  flag >= 0
    ? args.splice(flag, 2)[1]
    : (process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"));
const wanted = args;

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

/** Raw totals per session: every assistant message once, by its id. */
async function rawTotals(projects) {
  const sessions = new Map();
  const seen = new Set();
  const files = (await readdir(projects, { recursive: true }))
    .filter((name) => name.endsWith(".jsonl"))
    .sort();
  for (const file of files) {
    const lines = createInterface({
      input: createReadStream(join(projects, file)),
      crlfDelay: Infinity,
    });
    for await (const line of lines) {
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      const message = row?.message;
      if (row?.type !== "assistant" || row.isApiErrorMessage === true) continue;
      if (typeof message?.id !== "string" || typeof message.model !== "string")
        continue;
      if (message.model === "<synthetic>" || seen.has(message.id)) continue;
      seen.add(message.id);
      const id = String(row.sessionId);
      const totals = sessions.get(id) ?? { replies: 0 };
      totals.replies += 1;
      for (const [name, field] of METRICS)
        totals[name] = (totals[name] ?? 0) + count(message.usage?.[field]);
      sessions.set(id, totals);
    }
  }
  return sessions;
}

/** TraceDeck's own totals, from its JSON export over every day. */
function parserTotals() {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const out = execFileSync(
    process.execPath,
    [
      join(root, "packages", "cli", "dist", "main.js"),
      "export",
      "--format",
      "json",
      "--days",
      "3650",
    ],
    {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_CONFIG_DIR: claude },
      maxBuffer: 1 << 30,
    },
  );
  return new Map(JSON.parse(out).map((row) => [row.id, row]));
}

const raw = await rawTotals(join(claude, "projects"));
const parsed = parserTotals();
const ids =
  wanted.length > 0
    ? wanted
    : [...raw]
        .sort(([, a], [, b]) => b.replies - a.replies)
        .slice(0, 3)
        .map(([id]) => id);

let failed = false;
console.log("| session | metric | raw logs | TraceDeck | diff |");
console.log("| --- | --- | ---: | ---: | ---: |");
for (const id of ids) {
  for (const [name] of METRICS) {
    const expected = raw.get(id)?.[name] ?? 0;
    const actual = parsed.get(id)?.[name] ?? 0;
    const diff =
      expected === 0
        ? actual === 0
          ? 0
          : 1
        : Math.abs(actual - expected) / expected;
    failed ||= diff > MAX_DIFF;
    console.log(
      `| ${id.slice(0, 8)} | ${name} | ${expected} | ${actual} | ${(diff * 100).toFixed(2)}% |`,
    );
  }
}
process.exitCode = failed ? 1 : 0;
