import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { toCsv } from "./exportRows.js";
import {
  encode,
  MONDAY,
  rowsHolding,
  SECRETS,
  toLog,
  type Row,
} from "./fixtures.js";
import { maskNames } from "./mask.js";
import { redact } from "./redact.js";
import { findPrompt, replaySteps } from "./replay.js";
import { buildSessions } from "./sessions.js";
import { emptySummary, summarize } from "./summary.js";
import { plainLine, showHidden } from "./unicode.js";

/** Set FUZZ_RUNS for a longer search. */
const numRuns = Number(process.env["FUZZ_RUNS"] ?? 300);
const check = (property: fc.IAsyncProperty<unknown>) =>
  fc.assert(property, { numRuns });
const options = { timeout: 600_000 };

const anyText = fc.string({ unit: "binary", maxLength: 80 });
/** Text with many of the characters that the patterns look for. */
const trickyText = fc
  .array(
    fc.oneof(
      anyText,
      fc.constantFrom(
        ..."\"'`\\/:=;,.@-_[]{}<>&%\n\r\t \u200B\u202E".split(""),
        "password",
        "token=",
        "://",
        "\x1b[0m",
        "-----BEGIN PRIVATE KEY-----",
        "\\u003d",
        "%3D",
        "curl -u ",
        "Cookie: ",
        "C:\\Users\\",
        "/home/",
      ),
    ),
    { maxLength: 30 },
  )
  .map((parts) => parts.join(""));

async function readAll(log: Uint8Array): Promise<void> {
  const { summary, consumed } = await summarize(
    emptySummary("session-1", "-work", "x.jsonl"),
    [log],
  );
  expect(consumed).toBeLessThanOrEqual(log.length);
  buildSessions([summary], () => null);
  await replaySteps([[log]]);
  await findPrompt([log], "prompt", "title");
}

describe("random logs never crash the reader", () => {
  test("random bytes", options, () =>
    check(
      fc.asyncProperty(fc.uint8Array({ maxLength: 4000 }), (bytes) =>
        readAll(bytes),
      ),
    ),
  );

  test("random JSON rows", options, () =>
    check(
      fc.asyncProperty(fc.array(fc.json(), { maxLength: 20 }), (rows) =>
        readAll(encode(`${rows.join("\n")}\n`)),
      ),
    ),
  );

  test("real-looking rows with random values in any field", options, () => {
    const rows = rowsHolding("text");
    /** Puts a value somewhere inside a row, at a depth and place that the numbers choose. */
    const replaceIn = (
      value: unknown,
      path: number[],
      by: unknown,
    ): unknown => {
      const [step, ...rest] = path;
      if (step === undefined || typeof value !== "object" || value === null)
        return by;
      const keys = Object.keys(value);
      const key = keys[step % Math.max(keys.length, 1)];
      if (key === undefined) return by;
      const next = replaceIn((value as Row)[key], rest, by);
      return Array.isArray(value)
        ? value.map((item: unknown, index) =>
            String(index) === key ? next : item,
          )
        : { ...value, [key]: next };
    };
    return check(
      fc.asyncProperty(
        fc.array(
          fc.tuple(
            fc.nat(rows.length - 1),
            fc.array(fc.nat(20), { minLength: 1, maxLength: 5 }),
            fc.anything({ maxDepth: 3 }),
          ),
          { maxLength: 8 },
        ),
        async (changes) => {
          const changed: unknown[] = [...rows];
          for (const [at, path, value] of changes)
            changed[at] = replaceIn(changed[at], path, value);
          const lines = changed.map((row) => {
            try {
              return JSON.stringify(row) as string | undefined;
            } catch {
              return "{}"; // JSON has no form for some values, such as a bigint.
            }
          });
          await readAll(encode(`${lines.join("\n")}\n`));
        },
      ),
    );
  });
});

describe("random text never leaks or acts", () => {
  test("redact finds a planted secret", options, () =>
    check(
      fc.asyncProperty(
        trickyText,
        fc.constantFrom(...SECRETS),
        fc.constantFrom(" ", "\n", "\t", "  "),
        trickyText,
        (before, { text, secret }, space, after) => {
          const safe = redact(before + space + text + space + after);
          expect(safe).not.toContain(secret);
          return Promise.resolve();
        },
      ),
    ),
  );

  test("a planted secret never reaches a replay", options, () =>
    check(
      fc.asyncProperty(
        trickyText,
        fc.constantFrom(...SECRETS),
        async (around, { text, secret }) => {
          const log = toLog(rowsHolding(`${around} ${text} `, MONDAY));
          const shown = JSON.stringify(await replaySteps([[log]]));
          expect(shown).not.toContain(JSON.stringify(secret).slice(1, -1));
        },
      ),
    ),
  );

  test(
    "a CSV cell reads back as the same text, and is never a formula",
    options,
    () =>
      check(
        fc.asyncProperty(trickyText, trickyText, (one, two) => {
          const csv = toCsv([{ one, two }]);
          const line = `,${csv.slice("one,two\r\n".length, -2)}`;
          const cells = [
            ...line.matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))/g),
          ].map((found) => found[1]?.replaceAll('""', '"') ?? found[2] ?? "");
          expect(cells).toHaveLength(2);
          for (const [index, source] of [one, two].entries()) {
            const cell = cells[index] ?? "";
            expect(cell).not.toMatch(/(?:^|;)\s*[=+\-@]/);
            expect(cell.replaceAll("'", "")).toBe(source.replaceAll("'", ""));
          }
          return Promise.resolve();
        }),
      ),
  );

  test("hidden names do not appear", options, () => {
    const mask = maskNames([
      { project: "storefront", folder: "C:\\Users\\robin\\work\\storefront" },
      { project: "acme/my-api", folder: "/home/robin/acme/my-api" },
    ]);
    const separator = fc.constantFrom(..." \n\"'(),;:=/\\<>[]{}|".split(""));
    return check(
      fc.asyncProperty(
        trickyText,
        separator,
        fc.constantFrom(
          "storefront",
          "STOREFRONT",
          "my-api",
          "robin",
          "C:\\Users\\robin\\work\\storefront\\a.ts",
          "/home/robin/acme/my-api/x/y.ts",
        ),
        separator,
        trickyText,
        (before, left, name, right, after) => {
          const safe = mask.text(
            before + left + name + right + after,
            "storefront",
          );
          expect(safe).not.toMatch(/storefront|my-api|robin/i);
          return Promise.resolve();
        },
      ),
    );
  });

  test("shown text holds no control characters", options, () =>
    check(
      fc.asyncProperty(trickyText, (text) => {
        expect(showHidden(text)).not.toMatch(
          /[^\P{Cc}\t\r\n]|[\u202A-\u202E]/u,
        );
        expect(plainLine(text)).not.toMatch(/[\p{Cc}\p{Cf}]/u);
        return Promise.resolve();
      }),
    ),
  );
});
