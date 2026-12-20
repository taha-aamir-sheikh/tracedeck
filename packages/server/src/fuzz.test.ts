import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MONDAY, promptRow, toLog } from "@tracedeck/core/fixtures";
import fc from "fast-check";
import { expect, test } from "vitest";
import { findRepoRoot } from "./repo.js";
import { startHarness } from "./testing/harness.js";

/** Set FUZZ_RUNS for a longer search. */
const numRuns = Number(process.env["FUZZ_RUNS"] ?? 300);
const TIMEOUT = 600_000;

const piece = fc.oneof(
  fc.constantFrom(
    ...["..", ".", "", "%2e%2e", "%2f", "%5c", "..%2f", "%00", "\\", "//"],
    ...["api", "sessions", "session-1", "private.txt", ".claude", "C:", "~"],
    ...["?days=", "?t=", "&", "#", "%", "index.html", "app.js", "live2"],
  ),
  fc.string({ maxLength: 12 }).map((text) => encodeURIComponent(text)),
);

test(
  "no request path reaches a file that is not part of the page",
  { timeout: TIMEOUT },
  async () => {
    const { home, get } = await startHarness(
      toLog([promptRow("p", MONDAY, "hi")]),
    );
    await writeFile(join(home, "private.txt"), "PRIVATE FILE");
    await fc.assert(
      fc.asyncProperty(
        fc.array(piece, { maxLength: 10 }),
        fc.constantFrom("/", "", "%2f", "\\"),
        async (pieces, separator) => {
          const { status, body } = await get(`/${pieces.join(separator)}`);
          expect([200, 303, 400, 401, 403, 404]).toContain(status);
          expect(body).not.toContain("PRIVATE FILE");
          expect(body).not.toContain(JSON.stringify(home).slice(1, -1));
        },
      ),
      { numRuns },
    );
  },
);

test("a random working folder never breaks the search for its repo", () => {
  fc.assert(
    fc.property(
      fc.string({ unit: "binary" }),
      fc.constantFrom("", "/", "C:\\", "/work/", "\\\\?\\"),
      (text, start) => {
        const root = findRepoRoot(start + text);
        expect(root === null || typeof root === "string").toBe(true);
      },
    ),
    { numRuns },
  );
});
