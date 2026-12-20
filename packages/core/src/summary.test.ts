import { describe, expect, test } from "vitest";
import {
  encode,
  HOUR,
  limitRow,
  MINUTE,
  MONDAY,
  promptRow,
  replyRow,
  resultRow,
  summaryOf,
  toLog,
  toolRow,
} from "./fixtures.js";
import { EMPTY_CARRY, splitRows } from "./lines.js";
import { replaySteps } from "./replay.js";
import { emptySummary, summarize } from "./summary.js";

const start = emptySummary("session-1", "-work-shop", "x.jsonl");

describe("replies", () => {
  test("counts usage once when one reply spans several rows", async () => {
    const summary = await summaryOf([
      replyRow("a", MONDAY, "m1"),
      replyRow("b", MONDAY + 1, "m1"),
      replyRow("c", MONDAY + 2, "m2", { attributionPlugin: "example-plugin" }),
    ]);
    expect(summary.calls.map(({ id, plugin }) => [id, plugin])).toEqual([
      ["m1", null],
      ["m2", "example-plugin"],
    ]);
    expect(summary.calls[0]?.tokens).toEqual({
      input: 10,
      output: 20,
      cacheWrite: 300,
      cacheWrite1h: 200,
      cacheRead: 4000,
    });
  });

  test("ignores negative, missing and non-numeric token counts", async () => {
    const message = {
      id: "m1",
      model: "claude-opus-5-5",
      usage: {
        input_tokens: -5,
        output_tokens: "9",
        cache_creation: { ephemeral_1h_input_tokens: 7 },
      },
    };
    const summary = await summaryOf([replyRow("a", MONDAY, "m1", { message })]);
    expect(summary.calls[0]?.tokens).toEqual({
      input: 0,
      output: 0,
      cacheWrite: 0,
      cacheWrite1h: 0,
      cacheRead: 0,
    });
  });
});

describe("prompts", () => {
  test("keeps only typed prompts, as a time and a word count", async () => {
    const legacy = { origin: undefined };
    const summary = await summaryOf([
      promptRow("a", MONDAY, "please fix the example"),
      promptRow("b", MONDAY, "older prompt", legacy),
      promptRow("c", MONDAY, "<command-name>/clear</command-name>", legacy),
      promptRow("d", MONDAY, "[Request interrupted by user]", legacy),
      promptRow("e", MONDAY, "summary text", { isCompactSummary: true }),
      promptRow("f", MONDAY, "injected", { isMeta: true }),
      promptRow("g", MONDAY, "subagent task", { isSidechain: true }),
      promptRow("h", MONDAY, "done", { origin: { kind: "task-notification" } }),
    ]);
    expect(summary.prompts).toEqual([
      { id: "a", at: MONDAY, words: 4 },
      { id: "b", at: MONDAY, words: 2 },
    ]);
    expect(JSON.stringify(summary)).not.toContain("example");
  });

  test("does not count editor context or tags as words", async () => {
    const content = [
      {
        type: "text",
        text: "<ide_opened_file>The user opened a file</ide_opened_file>",
      },
      { type: "text", text: "<pasted_content>one two</pasted_content>" },
    ];
    const summary = await summaryOf([
      promptRow("a", MONDAY, "", { message: { content } }),
    ]);
    expect(summary.prompts[0]?.words).toBe(2);
  });
});

describe("tools, errors and limits", () => {
  test("records changed files, failures in a row and limits", async () => {
    const summary = await summaryOf([
      toolRow("a", MONDAY, "t1", "Edit", { file_path: "/work/shop/a.ts" }),
      resultRow("b", MONDAY, "t1", true),
      toolRow("c", MONDAY, "t2", "Read", { file_path: "/work/shop/b.ts" }),
      resultRow("d", MONDAY, "t2", false),
      toolRow("e", MONDAY, "t3", "Edit", { file_path: "/work/shop/a.ts" }),
      resultRow("f", MONDAY, "t3", true),
      limitRow("g", MONDAY, "five_hour", MONDAY + HOUR),
      replyRow("h", MONDAY, "x", {
        isApiErrorMessage: true,
        error: "server_error",
      }),
    ]);
    expect(summary.filesTouched).toEqual(["/work/shop/a.ts"]);
    expect(summary.errors.map(({ tool, streak }) => [tool, streak])).toEqual([
      ["Edit", 1],
      ["Edit", 2],
      [null, 0],
    ]);
    expect(summary.limits).toEqual([
      { at: MONDAY, type: "five_hour", resetsAt: MONDAY + HOUR },
    ]);
  });

  test("a denied call is not a failure, and a success ends the run", async () => {
    const summary = await summaryOf([
      toolRow("a", MONDAY, "t1", "Bash"),
      resultRow("b", MONDAY, "t1", true, { toolDenialKind: "user-rejected" }),
      toolRow("c", MONDAY, "t2", "Bash"),
      resultRow("d", MONDAY, "t2", true),
      toolRow("e", MONDAY, "t3", "Bash"),
      resultRow("f", MONDAY, "t3", false),
      toolRow("g", MONDAY, "t4", "Bash"),
      resultRow("h", MONDAY, "t4", true),
    ]);
    expect(summary.errors.map((error) => error.streak)).toEqual([1, 1]);
  });
});

describe("bad input", () => {
  test("gives an empty summary for an empty file", async () => {
    expect(await summarize(start, [])).toEqual({ summary: start, consumed: 0 });
  });

  test("skips malformed rows and keeps the rest", async () => {
    const log = [
      "{not json",
      "[]",
      "null",
      '"text"',
      "",
      '{"type":"user","uuid":"a","timestamp":"never"}',
      '{"type":"user","uuid":"b","timestamp":"-200000-01-01T00:00:00Z"}',
      '{"type":"assistant","uuid":"c","timestamp":"2026-01-05T00:00:00Z","message":5}',
      '{"type":"user","uuid":"d","timestamp":"2026-01-05T00:00:00Z","message":{"content":[null,7]}}',
      JSON.stringify(replyRow("e", MONDAY, "m1")),
    ];
    const { summary } = await summarize(start, [encode(`${log.join("\n")}\n`)]);
    expect(summary.skippedRows).toBe(6);
    expect(summary.calls).toHaveLength(1);
    expect(summary.prompts).toHaveLength(0);
  });

  test("is safe with names that exist on every object", async () => {
    const summary = await summaryOf([
      toolRow("a", MONDAY, "__proto__", "constructor"),
      resultRow("b", MONDAY, "__proto__", true),
      promptRow("c", MONDAY, "hi", { cwd: "__proto__" }),
    ]);
    expect(summary.errors[0]?.tool).toBe("constructor");
    expect(summary.cwds).toContainEqual(["__proto__", 1]);
  });

  test("ignores other row types without counting them as broken", async () => {
    const { summary } = await summarize(start, [
      encode('{"type":"mode","mode":"x"}\n'),
    ]);
    expect(summary).toEqual(start);
  });
});

describe("hostile rows", () => {
  test("counts that are far too large do not overflow", async () => {
    const usage = { input_tokens: 1e308, output_tokens: Number.MAX_VALUE };
    const summary = await summaryOf(
      ["m1", "m2"].map((id) =>
        replyRow(id, MONDAY, id, {
          message: { id, model: "claude-opus-5-5", usage },
        }),
      ),
    );
    for (const { tokens } of summary.calls)
      expect(tokens.input + tokens.output).toBeLessThan(1e13);
  });

  test("a row with endless nesting is skipped, and the next one is read", async () => {
    const deep = "[".repeat(200_000) + "]".repeat(200_000);
    const row = JSON.stringify(promptRow("a", MONDAY, "hi"));
    const log = `${row.slice(0, -1)},"x":${deep}}\n${JSON.stringify(promptRow("b", MONDAY, "hi"))}\n`;
    const { summary } = await summarize(start, [encode(log)]);
    expect(summary.skippedRows).toBe(1);
    expect(summary.prompts).toHaveLength(1);
  });

  test("a row full of keys keeps a limited number of them", async () => {
    const keys = Array.from(
      { length: 20_000 },
      (_key, index) =>
        `AKIA${index.toString(36).toUpperCase().padStart(16, "Q")}`,
    );
    const summary = await summaryOf([promptRow("a", MONDAY, keys.join(" "))]);
    expect(summary.secrets).toHaveLength(500);
    expect(summary.prompts).toHaveLength(1);
  });

  test("invalid UTF-8 and NUL bytes do not break a log", async () => {
    const bytes = Uint8Array.of(0xff, 0xfe, 0, 0xc3, 0x28, 0xed, 0xa0, 0x80);
    const row = encode(JSON.stringify(promptRow("a", MONDAY, "hi")));
    const inside = row.slice();
    inside.set(bytes, row.length - 40);
    const { summary } = await summarize(start, [
      bytes,
      encode("\n"),
      inside,
      encode("\n"),
      row,
      encode("\n"),
    ]);
    expect(summary.prompts.length).toBeGreaterThan(0);
  });

  test.each([
    ["one long word", `password=${"a".repeat(50e6)}`],
    ["many words", "a ".repeat(25e6)],
  ])(
    "a 50 MB line of %s is read without a crash or a hang",
    { timeout: 60_000 },
    async (_name, text) => {
      const log = toLog([promptRow("a", MONDAY, text)]);
      const { summary } = await summarize(start, [log]);
      const steps = await replaySteps([[log]]);
      expect(summary.prompts).toHaveLength(1);
      expect(steps).toHaveLength(1);
      expect(JSON.stringify(steps).length).toBeLessThan(25_000);
    },
  );
});

describe("reading in parts", () => {
  const rows = [
    promptRow("a", MONDAY, "héllo wörld"),
    toolRow("b", MONDAY + MINUTE, "t1", "Bash"),
    resultRow("c", MONDAY + 2 * MINUTE, "t1", true),
    replyRow("d", MONDAY + HOUR, "m1"),
    replyRow("e", MONDAY + HOUR, "m1"),
  ];

  test("gives the same result for every way of cutting the bytes", async () => {
    const log = toLog(rows);
    const whole = await summarize(start, [log]);
    for (const size of [1, 7, 64, 1000]) {
      const chunks: Uint8Array[] = [];
      for (let at = 0; at < log.length; at += size)
        chunks.push(log.subarray(at, at + size));
      expect(await summarize(start, chunks)).toEqual(whole);
    }
  });

  test("continues from the last complete row", async () => {
    const log = toLog(rows);
    const whole = await summarize(start, [log]);
    for (const cut of [1, 200, 500, 900, log.length - 1]) {
      const first = await summarize(start, [log.subarray(0, cut)]);
      expect(first.consumed).toBeLessThanOrEqual(cut);
      const second = await summarize(first.summary, [
        log.subarray(first.consumed),
      ]);
      expect(second.summary).toEqual(whole.summary);
      expect(first.consumed + second.consumed).toBe(log.length);
    }
  });

  test("does not change the summary it started from", async () => {
    const first = await summaryOf(rows);
    const copy = structuredClone(first);
    await summarize(first, [toLog([replyRow("z", MONDAY, "m9")])]);
    expect(first).toEqual(copy);
  });
});

describe("big input", () => {
  test("reads a 12 MB row that arrives in small chunks", async () => {
    const big = resultRow("a", MONDAY, "t1", false, {
      toolUseResult: "x".repeat(12_000_000),
    });
    const log = toLog([big, replyRow("b", MONDAY, "m1")]);
    const chunks: Uint8Array[] = [];
    for (let at = 0; at < log.length; at += 65_536)
      chunks.push(log.subarray(at, at + 65_536));
    const { summary, consumed } = await summarize(start, chunks);
    expect(summary.calls).toHaveLength(1);
    expect(summary.skippedRows).toBe(0);
    expect(consumed).toBe(log.length);
  });

  test("drops a row over the size limit without keeping its bytes", async () => {
    const tooLong = encode("x".repeat(600));
    const { carry } = splitRows(
      splitRows(EMPTY_CARRY, tooLong, 1000).carry,
      tooLong,
      1000,
    );
    expect(carry).toEqual({ parts: [], size: 1200, dropping: true });

    const log = [
      tooLong,
      tooLong,
      encode("\n"),
      toLog([replyRow("a", MONDAY, "m1")]),
    ];
    const { summary, consumed } = await summarize(start, log, 1000);
    expect(summary.skippedRows).toBe(1);
    expect(summary.calls).toHaveLength(1);
    expect(consumed).toBe(
      log.reduce((total, chunk) => total + chunk.length, 0),
    );
  });

  test("reads a very large file as a stream", { timeout: 60_000 }, async () => {
    const chunk = toLog(
      Array.from({ length: 1000 }, (_row, index) =>
        replyRow(`r${index}`, MONDAY, `m${index}`),
      ),
    );
    function* repeated(): Generator<Uint8Array> {
      for (let index = 0; index < 100; index += 1) yield chunk;
    }
    const { summary, consumed } = await summarize(start, repeated());
    expect(consumed).toBe(chunk.length * 100);
    expect(summary.calls).toHaveLength(1000);
  });
});
