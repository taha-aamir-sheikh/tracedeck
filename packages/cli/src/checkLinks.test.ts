import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";

const SCRIPT = join(import.meta.dirname, "../../../scripts/markdown-links.mjs");
const { linksIn } = (await import(pathToFileURL(SCRIPT).href)) as {
  linksIn: (text: string) => string[];
};

test("finds inline, reference and autolinks", () => {
  expect(linksIn("[a](docs/A.md) <https://example.com>\n[b]: ./B.md")).toEqual([
    "docs/A.md",
    "./B.md",
    "https://example.com",
  ]);
});

test("skips links in comments and code blocks", () => {
  expect(linksIn("<!-- [a](gone.md) -->\n```\n[b](gone.md)\n```")).toEqual([]);
});

test("strips a comment that one pass would rebuild from nested pieces", () => {
  // One pass removes the inner comment and leaves "<!-- [x](gone.md) -->".
  expect(linksIn("<!<!-- a -->-- [x](gone.md) -->")).toEqual([]);
});

test("handles empty and comment-only input", () => {
  expect(linksIn("")).toEqual([]);
  expect(linksIn("<!--<!--<!---->-->-->")).toEqual([]);
});
