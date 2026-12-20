import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";

const FOLDER = join(import.meta.dirname, "../../server/dist/web");
const LIMIT = 250 * 1024;

test("the whole production page, fonts included, is under 250 KB gzipped", () => {
  const sizes = readdirSync(FOLDER, { recursive: true, encoding: "utf8" })
    .filter((name) =>
      [".html", ".js", ".css", ".svg", ".woff2"].includes(extname(name)),
    )
    .map((name) => gzipSync(readFileSync(join(FOLDER, name))).length);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  console.info(`Page size: ${Math.round(total / 1024)} KB gzipped`);
  expect(sizes.length).toBeGreaterThanOrEqual(6);
  expect(total).toBeLessThan(LIMIT);
});
