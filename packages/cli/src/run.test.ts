import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { limitRow } from "@tracedeck/core/fixtures";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { HELP } from "./args.js";
import { progressLine, run } from "./run.js";

const NOW = Date.UTC(2026, 0, 7, 12);
const HOUR = 3_600_000;
const SECRET = "secret prompt words";

let home: string;
let log: string;
let cachePath: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-"));
  log = join(home, ".claude", "projects", "-work-shop", "session-1.jsonl");
  cachePath = join(home, ".tracedeck", "cache.json");
});

afterEach(() => rm(home, { recursive: true, force: true }));

const base = (id: string, at: number, cwd: string) => ({
  uuid: id,
  timestamp: new Date(at).toISOString(),
  sessionId: "session-1",
  cwd,
});

function reply(
  id: string,
  at = NOW - HOUR,
  cwd = join(home, "gone", "shop"),
): string {
  const usage = { input_tokens: 1000, output_tokens: 50_000 };
  const message = {
    id: `m-${id}`,
    model: "claude-opus-5-5",
    content: [],
    usage,
  };
  return `${JSON.stringify({ ...base(id, at, cwd), type: "assistant", message })}\n`;
}

const prompt = (id: string): string =>
  `${JSON.stringify({
    ...base(id, NOW - HOUR, join(home, "gone", "shop")),
    type: "user",
    origin: { kind: "human" },
    message: { content: SECRET },
  })}\n`;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

let claudeFolder: string | undefined;
afterEach(() => (claudeFolder = undefined));

async function cli(
  ...args: string[]
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run(args, {
    home,
    claudeFolder,
    now: () => NOW,
    timeZone: "UTC",
    out: (text) => (out += text),
    err: (text) => (err += text),
    showProgress: false,
    openBrowser: () => Promise.resolve(false),
    stopped: () => Promise.resolve(),
  });
  return { code, out, err };
}

interface SessionsJson {
  coverage: string;
  plan: string;
  sessions: {
    project: string;
    prompts: { words: number }[];
    tokens: { output: number };
  }[];
}

async function sessions(...args: string[]): Promise<SessionsJson> {
  return JSON.parse(
    (await cli("sessions", "--json", ...args)).out,
  ) as SessionsJson;
}

const output = async (): Promise<number | undefined> =>
  (await sessions()).sessions[0]?.tokens.output;

async function cacheEntries(): Promise<unknown> {
  const [, entries = ""] = (await readFile(cachePath, "utf8")).split("\n");
  return JSON.parse(entries);
}

describe("commands", () => {
  test.each(["summary", "sessions", "windows"])(
    "%s prints text and JSON",
    async (command) => {
      await write(log, prompt("a") + reply("b"));
      const text = await cli(command);
      expect(text).toMatchObject({ code: 0, err: "" });
      expect(text.out).toContain("This PC's Claude Code usage only");
      expect(text.out).toContain("$1.00");
      expect(text.out).toContain("Value at API prices");
      expect(text.out).not.toContain("Value = ");
      const json = JSON.parse((await cli(command, "--json")).out) as {
        coverage: string;
      };
      expect(json.coverage).toBe("This PC's Claude Code usage only");
    },
  );

  test.each(["summary", "sessions", "windows"])(
    "%s works with no usage",
    async (command) => {
      await write(log, "");
      const { code, out } = await cli(command);
      expect(code).toBe(0);
      expect(out).not.toMatch(/NaN|undefined|null/);
    },
  );

  test("summary names the limits in words, not as logged", async () => {
    const limits = [
      limitRow("l", NOW - HOUR, "five_hour", NOW + HOUR),
      limitRow("w", NOW - HOUR, "seven_day_opus", NOW + 99 * HOUR),
    ].map((row) => `${JSON.stringify(row)}\n`);
    await write(log, prompt("a") + reply("b") + limits.join(""));
    const { out } = await cli("summary");
    expect(out).toMatch(/ 5-hour /);
    expect(out).toMatch(/ weekly opus /);
    expect(out).not.toMatch(/five_hour|seven_day/);
  });

  test("filters by days and project", async () => {
    await write(log, reply("a") + reply("b", NOW - 50 * HOUR));
    const other = join(
      home,
      ".claude",
      "projects",
      "-work-blog",
      "session-2.jsonl",
    );
    await write(other, reply("c", NOW - HOUR, join(home, "gone", "blog")));
    expect((await sessions("--project", "SHOP")).sessions).toMatchObject([
      { project: "shop", tokens: { output: 100_000 } },
    ]);
    expect(
      (await sessions("--project", "shop", "--days", "1")).sessions,
    ).toMatchObject([{ tokens: { output: 50_000 } }]);
  });

  test("explains wrong usage", async () => {
    expect(await cli("--help")).toMatchObject({
      code: 0,
      out: HELP,
    });
    for (const args of [
      ["nope"],
      ["summary", "--days", "0"],
      ["summary", "--nope"],
      ["summary", "x"],
      ["summary", "--port", "5000"],
      ["--days", "3"],
      ["--port", "80"],
      ["--port", "x"],
      ["--port", "-1"],
      ["--extra"],
      ["--json=yes"],
      ["summary", "--print-link"],
    ]) {
      const { code, out, err } = await cli(...args);
      expect({ code, out }).toEqual({ code: 2, out: "" });
      expect(err).toContain("tracedeck --help");
    }
    expect((await cli("--extra")).err).toMatch(/^Unknown option --extra\.\n/);
    expect((await cli("--port", "-1")).err).toMatch(
      /^--port needs a value, as in --port <value>\.\n/,
    );
    expect((await cli("--json=yes")).err).toMatch(/^--json takes no value\.\n/);
    expect(await cli("summary")).toMatchObject({ code: 1, out: "" });
  });
});

describe("safety", () => {
  test("strips terminal control characters from log text", async () => {
    const evil = join(home, "gone", "sh\u001b[31mop\u202e\u009b2J");
    await write(log, reply("a", NOW - HOUR, evil));
    const text = await cli("sessions");
    expect(text.out).toContain("sh[31mop[U+202E]2J");
    const json = await cli("sessions", "--json");
    for (const { out } of [text, json])
      expect(out).not.toMatch(/[^\P{Cc}\n]|\p{Cf}/u);
    expect(
      (JSON.parse(json.out) as SessionsJson).sessions[0]?.project,
    ).toContain("\u202e");
  });

  test("keeps sessions whose folder was deleted", async () => {
    await write(log, reply("a"));
    expect((await sessions()).sessions[0]?.project).toBe("shop");
  });

  test("does not change anything under .claude", async () => {
    await write(log, prompt("a") + reply("b"));
    const before = await stat(log);
    await cli("summary");
    const after = await stat(log);
    expect([after.mtimeMs, after.size]).toEqual([before.mtimeMs, before.size]);
    expect(
      await readdir(join(home, ".claude"), { recursive: true }),
    ).toHaveLength(3);
  });

  test("does not follow links out of the logs folder", async () => {
    await write(log, reply("a"));
    const outside = join(home, "outside");
    await write(join(outside, "session-9.jsonl"), reply("z"));
    await symlink(
      outside,
      join(home, ".claude", "projects", "linked"),
      "junction",
    );
    expect((await sessions()).sessions).toHaveLength(1);
  });
});

describe("unusual folders", () => {
  test("reads the logs from CLAUDE_CONFIG_DIR, and never exports into it", async () => {
    claudeFolder = join(home, "moved claude");
    await write(
      join(claudeFolder, "projects", "-work-shop", "session-1.jsonl"),
      reply("a"),
    );
    expect(await output()).toBe(50_000);
    const { code } = await cli(
      "export",
      "--out",
      join(claudeFolder, "out.csv"),
    );
    expect(code).not.toBe(0);
    expect(await readdir(claudeFolder)).toEqual(["projects"]);
  });

  test("a missing logs folder is explained, and nothing is created in it", async () => {
    const { code, out, err } = await cli("summary");
    expect(code).toBe(1);
    expect(out + err).toMatch(/no .*logs/i);
    expect(await readdir(home)).not.toContain(".claude");
    expect(await readdir(home)).not.toContain(".tracedeck");
  });

  test("spaces and letters of any language work in paths", async () => {
    const folder = join(home, "Zoë Müller 東京 данные");
    claudeFolder = join(folder, ".claude");
    const name = "-work-Zoë Müller 東京";
    await write(
      join(claudeFolder, "projects", name, "session 1.jsonl"),
      reply("a", NOW - HOUR, join(folder, "café проект")),
    );
    const [session] = (await sessions()).sessions;
    expect(session?.project).toBe("café проект");
  });

  test("paths longer than 260 characters work", async () => {
    const long = "a".repeat(120);
    await write(
      join(home, ".claude", "projects", long, long, "subagents", "x.jsonl"),
      reply("a", NOW - HOUR, join(home, long, long, long)),
    );
    expect(await output()).toBe(50_000);
  });
});

describe("cache", () => {
  test("holds no prompt text and leaves no temporary files", async () => {
    await write(log, prompt("a") + reply("b"));
    expect((await sessions()).sessions[0]?.prompts).toMatchObject([
      { words: 3 },
    ]);
    expect(await readFile(cachePath, "utf8")).not.toMatch(
      /secret prompt|prompt words/,
    );
    expect((await readdir(dirname(cachePath))).sort()).toEqual([
      "cache.json",
      "config.json",
      "status.json",
    ]);
  });

  test("reads only the new part of a log that grew", async () => {
    await write(log, reply("a") + reply("b").slice(0, 40));
    expect(await output()).toBe(50_000);
    expect(await cacheEntries()).toMatchObject([
      [expect.anything(), { offset: reply("a").length }],
    ]);
    await appendFile(log, reply("b").slice(40));
    expect(await output()).toBe(100_000);
  });

  test("reads a log again if it shrank or was rewritten", async () => {
    await write(log, reply("a") + reply("b"));
    expect(await output()).toBe(100_000);
    await write(log, reply("c"));
    expect(await output()).toBe(50_000);
    await write(log, reply("d") + reply("e") + reply("f"));
    expect(await output()).toBe(150_000);
  });

  test("forgets logs that disappeared", async () => {
    await write(log, reply("a"));
    await write(join(dirname(log), "session-2.jsonl"), reply("b"));
    expect((await sessions()).sessions).toHaveLength(2);
    await rm(log);
    expect((await sessions()).sessions).toHaveLength(1);
    expect(await cacheEntries()).toHaveLength(1);
  });

  test("ignores a damaged or older cache and rebuilds it", async () => {
    await write(log, reply("a"));
    await cli("summary");
    const good = await readFile(cachePath, "utf8");
    const oldBody = '[["x",{}]]';
    const oldHash = createHash("sha256").update(oldBody).digest("hex");
    const damaged = [
      "",
      "{}",
      good.slice(0, -20),
      good.replace("50000", "99999"),
      `0 ${oldHash}\n${oldBody}`,
    ];
    for (const content of damaged) {
      await writeFile(cachePath, content);
      expect(await output()).toBe(50_000);
      expect(await readFile(cachePath, "utf8")).toBe(good);
    }
  });

  test("still reports when the cache cannot be saved", async () => {
    await write(log, reply("a"));
    await mkdir(cachePath, { recursive: true });
    const { code, err } = await cli("summary");
    expect(code).toBe(0);
    expect(err).toContain("Could not save the cache");
  });
});

describe("config", () => {
  const configPath = (): string => join(home, ".tracedeck", "config.json");

  test("creates the default and reads every plan", async () => {
    await write(log, reply("a"));
    expect((await sessions()).plan).toBeNull();
    expect((await cli("summary")).out).toContain("plan: not chosen");
    expect(JSON.parse(await readFile(configPath(), "utf8"))).toEqual({
      plan: null,
      alerts: {
        limitOn: true,
        limitPercent: 80,
        paceOn: true,
        paceMultiple: 2,
        notify: false,
      },
    });
    for (const plan of ["max", "ultra", "api"]) {
      await write(configPath(), JSON.stringify({ plan }));
      expect((await sessions()).plan).toBe(plan);
    }
  });

  test("warns about a bad config without overwriting it", async () => {
    await write(log, reply("a"));
    for (const content of ["{broken", '{"plan":"gold"}', "null", ""]) {
      await write(configPath(), content);
      const { code, err } = await cli("summary");
      expect(code).toBe(0);
      expect(err).toContain("Using none until you choose one.");
      expect(await readFile(configPath(), "utf8")).toBe(content);
    }
  });

  test.skipIf(process.platform === "win32")(
    "files are for their owner only",
    async () => {
      await write(log, reply("a"));
      await cli("summary");
      for (const path of [configPath(), cachePath]) {
        expect((await stat(path)).mode & 0o777).toBe(0o600);
      }
    },
  );
});

test("shows progress for large reads and then clears the line", () => {
  const shown: string[] = [];
  const onProgress = progressLine((text) => shown.push(text));
  for (const done of [1e9, 1.001e9, 2e9]) onProgress(done, 2e9);
  expect(shown).toEqual([
    "\rReading logs: 50% (1.0 of 2.0 GB)",
    "\rReading logs: 100% (2.0 of 2.0 GB)",
    "\r\u001b[K",
  ]);
  shown.length = 0;
  progressLine((text) => shown.push(text))(10, 10);
  expect(shown).toEqual([]);
});
