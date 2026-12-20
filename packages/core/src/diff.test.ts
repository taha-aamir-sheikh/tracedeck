import { describe, expect, test } from "vitest";
import { loggedDiff, plannedDiff } from "./diff.js";
import { randomText, SECRETS } from "./fixtures.js";

const lines = (diff: ReturnType<typeof plannedDiff>) =>
  diff?.hunks.flatMap((hunk) => hunk.lines);

describe("plannedDiff", () => {
  test("keeps equal lines at both ends as context", () => {
    const diff = plannedDiff({
      old_string: "a\nb\nc\nd",
      new_string: "a\nB\nB2\nd",
    });
    expect(lines(diff)).toEqual([" a", "-b", "-c", "+B", "+B2", " d"]);
    expect(diff).toMatchObject({ added: 2, removed: 2 });
  });

  test("numbers the lines of a new file only", () => {
    expect(plannedDiff({ content: "a\r\nb\n" })).toEqual({
      added: 2,
      removed: 0,
      hunks: [{ oldStart: 1, newStart: 1, lines: ["+a", "+b"] }],
      hiddenLines: 0,
    });
    const edit = plannedDiff({ old_string: "a\na", new_string: "a" });
    expect(edit?.hunks[0]).toMatchObject({ newStart: null });
    expect(lines(edit)).toEqual([" a", "-a"]);
  });

  test("is empty for missing, empty or wrong input", () => {
    for (const input of [{}, { content: "" }, { content: 7 }])
      expect(plannedDiff(input)).toBeNull();
    for (const result of [null, "text", { structuredPatch: "x" }])
      expect(loggedDiff(result)).toBeNull();
  });

  test("cuts very long diffs and lines, but counts everything", () => {
    const content = `${"x ".repeat(5000)}\n${"y\n".repeat(99_999)}`;
    const diff = plannedDiff({ content });
    expect(diff).toMatchObject({ added: 100_000, hiddenLines: 99_600 });
    expect(lines(diff)).toHaveLength(400);
    expect(lines(diff)?.[0]).toHaveLength(304);
  });
});

describe("secrets in a diff", () => {
  test.each(SECRETS)("$name", ({ text, secret, type }) => {
    const logged = text.split("\n");
    const diff = loggedDiff({
      structuredPatch: [
        {
          oldStart: 1,
          newStart: 1,
          lines: [" a", ...logged.map((line) => `+${line}`), " z"],
        },
      ],
    });
    const shown = lines(diff) ?? [];
    expect(shown).toHaveLength(logged.length + 2);
    expect(shown.at(-1)).toBe(" z");
    expect(shown.join("\n")).toContain(`[hidden:${type}]`);
    for (const part of secret.split("\n"))
      expect(shown.join("\n")).not.toContain(part);
  });

  test("hides the middle of a private key when the file holds one", () => {
    const body = randomText(64);
    const structuredPatch = [
      { oldStart: 9, newStart: 9, lines: [` ${body}`, `-${body}`, "+note"] },
    ];
    const originalFile = `-----BEGIN PRIVATE KEY-----\n${body}`;
    expect(lines(loggedDiff({ structuredPatch, originalFile }))).toEqual([
      " [hidden:private-key]",
      "-[hidden:private-key]",
      "+note",
    ]);
  });
});
