import { describe, expect, test } from "vitest";
import { maskNames } from "@tracedeck/core/mask";
import type { Names } from "../names.js";
import { replay, step } from "../testing/data.js";
import { changedFiles, offset, summaryText, timelineRows } from "./steps.js";

const SHOWN: Names = {
  hidden: false,
  toggle: () => undefined,
  project: (name) => name,
  text: (text) => text,
  hiding: maskNames([]),
};

const CART = "/home/robin/acme/storefront/src/cart.ts";
const diff = { added: 4, removed: 1, hunks: [], hiddenLines: 0 };
const edit = step({ kind: "edit", tool: "Edit", file: CART, diff });

describe("timelineRows", () => {
  const read = step({ kind: "read" });
  const steps = [
    step(),
    read,
    read,
    step({ kind: "read", failed: true }),
    read,
    edit,
    step({ kind: "error", call: 6 }),
  ];
  const rows = (filter: Parameters<typeof timelineRows>[1]) =>
    timelineRows(steps, filter).map(({ first, last }) => [first, last]);

  test("joins reads in a row, but not failed ones", () => {
    expect(rows("all")).toEqual([
      [1, 1],
      [2, 3],
      [4, 4],
      [5, 5],
      [6, 6],
      [7, 7],
    ]);
  });

  test("filters by kind, and by file with the errors of that file", () => {
    expect(rows("edit")).toEqual([[6, 6]]);
    expect(rows("error")).toEqual([[7, 7]]);
    expect(rows({ file: CART })).toEqual([
      [6, 6],
      [7, 7],
    ]);
    expect(timelineRows([], "all")).toEqual([]);
  });
});

test("adds up the changes of each file, without failed edits", () => {
  const other = step({ kind: "edit", file: "b.ts" });
  expect(changedFiles([edit, edit, { ...edit, failed: true }, other])).toEqual([
    { file: CART, added: 8, removed: 2 },
    { file: "b.ts", added: 0, removed: 0 },
  ]);
});

test("shows active time from the start of the session, without breaks", () => {
  const time = (clock: string): number => Date.parse(`2026-01-13T${clock}Z`);
  const spans = [
    [time("09:05:00"), time("10:07:05")],
    // An overnight break counts as nothing.
    [time("23:00:00"), time("23:10:00")],
  ] as const;
  const at = (clock: string): string => offset(`2026-01-13T${clock}Z`, spans);
  expect(at("09:05:07.900")).toBe("0:07");
  expect(at("10:07:05.000")).toBe("1:02:05");
  expect(at("09:00:00.000")).toBe("0:00");
  expect(at("22:00:00.000")).toBe("1:02:05");
  expect(at("23:05:00.000")).toBe("1:07:05");
});

describe("summaryText", () => {
  const session = replay({
    title: "Fix `cart.total()` in storefront with [hidden:aws-key]",
    steps: [
      step({ text: "const secretCode = 1;" }),
      edit,
      step({ kind: "run", tool: "Bash", text: "rm -rf build", failed: true }),
      step({
        kind: "error",
        at: "2026-01-13T09:06:30.000Z",
        call: 3,
        fix: 5,
        output: { head: "TypeError: x()", hiddenLines: 0, tail: "" },
      }),
      step({ kind: "run", tool: "Bash", text: "rm -rf build" }),
    ],
  });

  test("gives the facts, files and errors, without code or output", () => {
    const text = summaryText(session, SHOWN);
    expect(text.split("\n").slice(0, 2)).toEqual([
      "Fix [code] in storefront with [hidden: aws-key]",
      "Project: storefront",
    ]);
    expect(text).toContain("Files changed: 1");
    expect(text).toContain("- src/cart.ts (+4 -1)");
    expect(text).toContain("- Bash failed at 1:30, worked again in step 5");
    for (const code of ["cart.total", "secretCode", "rm -rf", "TypeError"])
      expect(text).not.toContain(code);
  });

  test("masks names while they are hidden", () => {
    const folder = "/home/robin/acme/storefront";
    const mask = maskNames([{ project: "storefront", folder }]);
    const text = summaryText(session, { ...SHOWN, ...mask, hidden: true });
    expect(text).toContain("- …/Project A/src/cart.ts (+4 -1)");
    expect(text).not.toMatch(/storefront|robin|acme/);
  });

  test("works for a session without steps or a title", () => {
    const text = summaryText(replay({ title: null, steps: [] }), SHOWN);
    expect(text).toMatch(/^Untitled session · Jan 13\n/);
    expect(text).not.toContain("Files:");
  });
});
