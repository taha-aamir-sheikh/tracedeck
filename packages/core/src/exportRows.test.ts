import { describe, expect, test } from "vitest";
import {
  dailyRows,
  sessionRows,
  toCsv,
  toJson,
  type NamedSession,
} from "./exportRows.js";
import { maskNames } from "./mask.js";
import { NO_TOKENS } from "./tokens.js";

const SESSION: NamedSession = {
  id: "session-1",
  title: "Fix the storefront cart in /home/robin/acme/storefront/src/cart.ts",
  project: "storefront",
  repoRoot: null,
  cwd: "/home/robin/acme/storefront",
  startedAt: "2026-01-05T09:00:00.000Z",
  endedAt: "2026-01-05T10:00:00.000Z",
  activeMs: 3_600_000,
  totalActiveMs: 7_200_000,
  partial: true,
  number: 14,
  models: ["claude-opus-5-5"],
  prompts: [{ at: "2026-01-05T09:00:00.000Z", words: 4 }],
  toolCalls: 3,
  filesTouched: ["/home/robin/acme/storefront/src/cart.ts"],
  errors: [],
  tokens: { ...NO_TOKENS, output: 1000 },
  peakContextTokens: 1000,
  valueUsd: 1.234567,
  unpricedCalls: 0,
  waste: [],
};

describe("CSV", () => {
  test.each([
    ["plain", "plain"],
    ["a, b", '"a, b"'],
    ['say "hi"', '"say ""hi"""'],
    ["two\nlines", '"two\nlines"'],
    ["two\r\nlines", '"two\r\nlines"'],
    ["=1+1", "'=1+1"],
    ["+1", "'+1"],
    ["-1", "'-1"],
    ["@SUM(A1)", "'@SUM(A1)"],
    ["  =1+1", "'  =1+1"],
    ["\t=1", "'\t=1"],
    ["a;=1+1", `"a;'=1+1"`],
    ["a\t=1+1", "a\t'=1+1"],
    ["＝1+1", "'＝1+1"],
    ['=HYPERLINK("http://x","y")', `"'=HYPERLINK(""http://x"",""y"")"`],
  ])("writes %j so that it stays text", (text, cell) => {
    expect(toCsv([{ text }])).toBe(`text\r\n${cell}\r\n`);
  });

  test("numbers stay numbers, and an empty list is an empty file", () => {
    expect(toCsv([{ a: -1.5, b: "x" }])).toBe("a,b\r\n-1.5,x\r\n");
    expect(toCsv([]).trim()).toBe("");
    expect(JSON.parse(toJson([]))).toEqual([]);
  });
});

describe("rows", () => {
  test("a session has its facts, without control characters", () => {
    const title = "Fix\u001b[31m the\u202e cart";
    expect(sessionRows([{ ...SESSION, title }])).toEqual([
      {
        id: "session-1",
        title: "Fix[31m the[U+202E] cart",
        project: "storefront",
        started: "2026-01-05T09:00:00.000Z",
        ended: "2026-01-05T10:00:00.000Z",
        active_in_period: 60,
        active_total: 120,
        models: "claude-opus-5-5",
        prompts: 1,
        tool_calls: 3,
        files_changed: 1,
        errors: 0,
        input_tokens: 0,
        output_tokens: 1000,
        cache_write_tokens: 0,
        cache_read_tokens: 0,
        value_at_api_prices_usd: 1.2346,
      },
    ]);
  });

  test("a mask hides names in every column", () => {
    const mask = maskNames([
      { project: "storefront", folder: "/home/robin/acme/storefront" },
    ]);
    const csv = toCsv(sessionRows([SESSION], mask));
    expect(csv).toContain("session-1,Session 14,Project A,");
    expect(csv).not.toMatch(/storefront|robin|acme/i);
  });

  test("a session without a title gets a name", () => {
    const startedAt = new Date(2025, 11, 5, 12).toISOString();
    const [row] = sessionRows([{ ...SESSION, title: null, startedAt }]);
    expect(row?.["title"]).toBe("Untitled session · Dec 5");
  });

  test("a day has its usage", () => {
    const usage = {
      calls: 2,
      tokens: NO_TOKENS,
      valueUsd: 3,
      unpricedCalls: 0,
    };
    const day = { date: "2026-01-05", sessions: 1, prompts: 4, usage };
    expect(toCsv(dailyRows([day]))).toBe(
      "date,sessions,prompts,replies,input_tokens,output_tokens,cache_write_tokens,cache_read_tokens,value_at_api_prices_usd\r\n2026-01-05,1,4,2,0,0,0,0,3\r\n",
    );
  });
});
