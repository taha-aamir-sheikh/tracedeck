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
import {
  HOUR,
  MONDAY,
  rowsHolding,
  SECRETS,
  toLog,
} from "@tracedeck/core/fixtures";
import { CONTROLS, MARKUP, MISLEADING } from "@tracedeck/core/hostile";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { run } from "./run.js";
import { statusLine } from "./statusline.js";

const CSV = ["export", "--format", "csv"];
const JSON_FILE = ["export", "--format", "json"];
const COMMANDS = [
  ["summary"],
  ["summary", "--json"],
  ["sessions"],
  ["sessions", "--json"],
  ["windows"],
  ["windows", "--json"],
  CSV,
  JSON_FILE,
  [...CSV, "--daily"],
  [...CSV, "--hide-names"],
  ["export"],
  ["summary", "--project", "nothing like this"],
  ["nonsense"],
];

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-hostile-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

/** One session per text, with the text in every place that a log can hold text. */
async function logsHolding(texts: readonly string[]): Promise<void> {
  const folder = join(home, ".claude", "projects", "-work-shop");
  await mkdir(folder, { recursive: true });
  for (const [index, text] of texts.entries()) {
    const rows = rowsHolding(text).map((row) => ({
      ...row,
      uuid: `${index}-${String(row["uuid"])}`,
    }));
    await writeFile(join(folder, `session-${index}.jsonl`), toLog(rows));
  }
}

async function outputOf(args: readonly string[]): Promise<string> {
  let printed = "";
  await run([...args], {
    home,
    now: () => MONDAY + HOUR / 2,
    timeZone: "UTC",
    out: (text) => (printed += `${text}\n`),
    err: (text) => (printed += text),
    showProgress: false,
    openBrowser: () => Promise.resolve(true),
    stopped: () => Promise.resolve(),
  });
  return printed;
}

describe("hostile text in logs", () => {
  test("cannot act on a terminal in any command", async () => {
    await logsHolding([...CONTROLS, ...MISLEADING]);
    for (const args of COMMANDS) {
      const printed = await outputOf(args);
      expect(printed.length, args.join(" ")).toBeGreaterThan(0);
      expect(printed, args.join(" ")).not.toMatch(
        /[^\P{Cc}\r\n\t]|[\u202A-\u202E\u2060-\u2069\u200B-\u200F]/u,
      );
      expect(printed).not.toMatch(/(?:^|[^\r])\r(?!\n)/);
    }
  });

  test("is marked where it hides or reorders text", async () => {
    await logsHolding(MISLEADING);
    const printed = await outputOf(CSV);
    expect(printed).toContain("photo[U+202E]gpj.exe");
    expect(printed).toContain("in[U+200B]visible");
  });

  test("is exported as plain text, whatever markup it holds", async () => {
    await logsHolding(MARKUP);
    const rows = JSON.parse(await outputOf(JSON_FILE)) as {
      title: string;
    }[];
    expect(rows).toHaveLength(MARKUP.length);
    expect(rows.map(({ title }) => title)).toContain("__proto__");
  });

  test("never reaches the status line", () => {
    for (const text of [...CONTROLS, ...MARKUP, ...MISLEADING]) {
      const input = JSON.stringify({
        model: { display_name: text },
        workspace: { current_dir: text },
        rate_limits: { five_hour: { used_percentage: text, resets_at: text } },
        context_window: { used_percentage: text },
        cost: { total_cost_usd: text },
        [text]: text,
      });
      expect(statusLine(input, "", MONDAY)).toBe("TraceDeck");
    }
  });
});

test("no output and no saved file holds a full secret", async () => {
  await logsHolding(SECRETS.map(({ text }) => text));
  const places = new Map<string, string>();
  for (const args of COMMANDS) places.set(args.join(" "), await outputOf(args));
  await outputOf([]);
  const folder = join(home, ".tracedeck");
  for (const name of await readdir(folder))
    places.set(name, await readFile(join(folder, name), "utf8"));
  expect([...places.keys()]).toEqual(
    expect.arrayContaining(["cache.json", "status.json", "config.json"]),
  );
  expect(places.get(CSV.join(" "))).toContain("[hidden:");
  for (const [place, text] of places)
    for (const { name, secret } of SECRETS)
      for (const line of secret
        .split("\n")
        .filter((one) => !one.startsWith("-----"))) {
        expect(text, `${name} in ${place}`).not.toContain(line);
        expect(text, `${name} in ${place}`).not.toContain(
          JSON.stringify(line).slice(1, -1),
        );
      }
});
