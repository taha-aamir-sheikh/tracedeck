import { describe, expect, test } from "vitest";
import { CONTROLS, MISLEADING } from "./hostile.js";
import { hasLookAlikes, plainLine, showHidden } from "./unicode.js";

describe("hidden characters", () => {
  test.each([
    ["photo\u202Egpj.exe", "photo[U+202E]gpj.exe"],
    ["in\u200Bvisible", "in[U+200B]visible"],
    ["a\u200B\u200B\u200Bb", "a[U+200B and 2 more]b"],
    ["pay\u200Dpal", "pay[U+200D]pal"],
    [`x${String.fromCodePoint(0xe0041, 0xe0042)}`, "x[U+E0041 and 1 more]"],
  ])("are shown as their code: %j", (text, shown) => {
    expect(showHidden(text)).toBe(shown);
  });

  test.each([
    "tab\tand\nline",
    "family 👨‍👩‍👧 and England 🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    "می‌خواهم and עברית",
    "naïve café 東京",
  ])("normal text stays as it is: %j", (text) => {
    expect(showHidden(text)).toBe(text);
  });

  test("a mark at the start of a file is dropped", () => {
    expect(showHidden("\uFEFFtext")).toBe("text");
  });

  test.each([...CONTROLS, ...MISLEADING, "two\nlines\u2028more\u2029"])(
    "one plain line holds nothing that can act or hide: %j",
    (text) => {
      expect(plainLine(text)).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
    },
  );
});

describe("look-alike letters", () => {
  test.each(["src/pаyments.ts", "Аpp/main.ts", "gοοgle", "src/сора/x.ts"])(
    "are noticed in %s",
    (name) => {
      expect(hasLookAlikes(name)).toBe(true);
    },
  );

  test.each([
    "src/payments.ts",
    "документы/отчёт.ts",
    "сор",
    "東京/main.ts",
    "café/ñandú.ts",
    "",
  ])("are not claimed for %j", (name) => {
    expect(hasLookAlikes(name)).toBe(false);
  });
});
