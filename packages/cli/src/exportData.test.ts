import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MONDAY,
  promptRow,
  replyRow,
  SECRETS,
  toLog,
  type Row,
} from "@tracedeck/core/fixtures";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { run } from "./run.js";

const ROOT = "/home/robin/acme/storefront";

let home: string;
let folder: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-export-"));
  folder = join(home, ".claude", "projects", "-home-robin-acme-storefront");
  await mkdir(folder, { recursive: true });
});
afterEach(() => rm(home, { recursive: true, force: true }));

const addSession = (id: string, prompt: string, at = MONDAY): Promise<void> => {
  const rows: Row[] = [
    promptRow(`${id}-p`, at, prompt),
    replyRow(`${id}-r`, at + 1000, `${id}-m`),
  ];
  const placed = rows.map((row) => ({ ...row, cwd: ROOT, sessionId: id }));
  return writeFile(join(folder, `${id}.jsonl`), toLog(placed));
};

async function tracedeck(...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(args, {
    home,
    now: () => MONDAY + 3_600_000,
    timeZone: "UTC",
    out: (text) => (out += `${text}\n`),
    err: (text) => (err += text),
    showProgress: false,
    openBrowser: () => Promise.resolve(true),
    stopped: () => Promise.resolve(),
  });
  return { code, out, err };
}

describe("tracedeck export", () => {
  test("writes sessions as CSV, with text that no spreadsheet runs", async () => {
    await addSession("s1", '=HYPERLINK("http://x"), then "quote" it');
    const { code, out } = await tracedeck("export", "--format", "csv");
    expect(code).toBe(0);
    const [head, row] = out.split("\r\n");
    expect(head).toMatch(
      /^id,title,project,started,ended,active_in_period,active_total,/,
    );
    expect(row).toContain(
      `s1,"'=HYPERLINK(""http://x""), then ""quote"" it",storefront,2026-01-05T00:00:00.000Z,`,
    );
  });

  test("writes sessions or usage per day as JSON", async () => {
    await addSession("s1", "Fix the cart");
    await addSession("s2", "Add a menu", MONDAY - 86_400_000);
    const sessions = await tracedeck("export", "--format", "json");
    expect(JSON.parse(sessions.out)).toMatchObject([
      { id: "s1", title: "Fix the cart", prompts: 1 },
      { id: "s2", title: "Add a menu", prompts: 1 },
    ]);
    const days = await tracedeck("export", "--format", "json", "--daily");
    expect(JSON.parse(days.out)).toMatchObject([
      { date: "2026-01-04", sessions: 1, replies: 1 },
      { date: "2026-01-05", sessions: 1, replies: 1 },
    ]);
    const today = ["export", "--format", "json", "--days", "1"];
    expect(JSON.parse((await tracedeck(...today)).out)).toHaveLength(1);
  });

  test("holds no secrets", async () => {
    for (const [index, { text }] of SECRETS.entries())
      await addSession(`s${index}`, text);
    for (const format of ["csv", "json"]) {
      const { out } = await tracedeck("export", "--format", format);
      expect(out).toContain("[hidden:aws-key]");
      for (const { secret } of SECRETS)
        for (const line of secret.split("\n")) expect(out).not.toContain(line);
    }
  });

  test("--hide-names masks projects, folders and people", async () => {
    await addSession("s1", `Ask robin about ${ROOT}/src/cart.ts in storefront`);
    const open = await tracedeck("export", "--format", "csv");
    expect(open.out).toContain("storefront");
    const args = ["export", "--format", "csv", "--hide-names"];
    const { out } = await tracedeck(...args);
    expect(out).toContain("Project A");
    expect(out).not.toMatch(/robin|acme|storefront/i);
  });

  test("--out writes a new file, but never over another or into ~/.claude", async () => {
    await addSession("s1", "Fix the cart");
    const file = join(home, "sessions.csv");
    const args = ["export", "--format", "csv", "--out"];
    const first = await tracedeck(...args, file);
    expect(first).toMatchObject({ code: 0, out: "" });
    expect(first.err).toContain("Wrote 1 rows to");
    const saved = await readFile(file, "utf8");
    expect(saved).toContain("Fix the cart");

    const again = await tracedeck(...args, file);
    expect(again.code).toBe(1);
    expect(again.err).toContain("already exists");
    expect(await readFile(file, "utf8")).toBe(saved);

    for (const path of [
      join(home, ".claude", "x.csv"),
      join(home, "other", "..", ".claude", "x.csv"),
      join(folder, "x.csv"),
    ]) {
      const refused = await tracedeck(...args, path);
      expect(refused.code).toBe(1);
      expect(refused.err).toContain("never writes in Claude Code's folder");
      await expect(readFile(path)).rejects.toThrow();
    }
    const missing = await tracedeck(...args, join(home, "none", "x.csv"));
    expect(missing.err).toContain("There is no folder");
  });

  test.each([
    [["export"], "export needs --format"],
    [["export", "--format", "xml"], "export needs --format"],
    [["export", "--format", "csv", "--json"], "Use --format json"],
    [["export", "--format", "csv", "--days", "0"], "--days must be"],
    [["summary", "--format", "csv"], "work only with export"],
  ])("%j explains what is wrong", async (args, message) => {
    const { code, err } = await tracedeck(...args);
    expect(code).toBe(2);
    expect(err).toContain(message);
  });
});
