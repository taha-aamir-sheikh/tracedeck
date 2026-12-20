import { expect, test } from "vitest";
import {
  encode,
  limitRow,
  MINUTE,
  MONDAY,
  promptRow,
  randomText,
  replyRow,
  resultRow,
  toLog,
  toolRow,
  type Row,
} from "./fixtures.js";
import { findPrompt, replaySteps } from "./replay.js";

const at = (minute: number): number => MONDAY + minute * MINUTE;

const reply = (id: string, minute: number, text: string, more: Row = {}) => {
  const row = replyRow(id, at(minute), `message-${id}`, more);
  const message = row["message"] as Row;
  return { ...row, message: { ...message, content: [{ type: "text", text }] } };
};

test("turns a session into ordered steps", async () => {
  const main = toLog([
    promptRow("p1", at(0), "Fix the cart"),
    toolRow("t1", at(1), "a", "Read", { file_path: "/work/shop/cart.ts" }),
    resultRow("r1", at(2), "a", false),
    toolRow("t2", at(3), "b", "Edit", {
      file_path: "/work/shop/cart.ts",
      old_string: "1",
      new_string: "2",
    }),
    resultRow("r2", at(4), "b", false),
    toolRow("t3", at(5), "c", "Bash", { command: "pnpm test" }),
    resultRow("r3", at(6), "c", true),
    toolRow("t4", at(7), "d", "Task", { description: "Check it" }),
    reply("a1", 9, "All done"),
    limitRow("l1", at(10), "five_hour", at(60)),
  ]);
  const subagent = toLog([reply("s1", 8, "Looks good", { isSidechain: true })]);
  const steps = await replaySteps([[main], [subagent]]);
  expect(
    steps.map(({ kind, title, filesChanged }) => [kind, title, filesChanged]),
  ).toEqual([
    ["prompt", "Fix the cart", []],
    ["read", "Read /work/shop/cart.ts", []],
    ["edit", "Edit /work/shop/cart.ts", ["/work/shop/cart.ts"]],
    ["command", "Bash pnpm test", []],
    ["error", "Bash failed", []],
    ["tool", "Task Check it", []],
    ["reply", "Subagent: Looks good", []],
    ["reply", "All done", []],
    ["error", "Plan limit reached", []],
  ]);
  expect(steps[2]).toMatchObject({
    at: "2026-01-05T00:03:00.000Z",
    detail: "2\n\nexample",
    tokens: { output: 20 },
  });
});

test("counts each reply's tokens once and each repeated row once", async () => {
  const first = reply("a1", 0, "one");
  const second = { ...reply("a1", 0, "two"), uuid: "a2" };
  const steps = await replaySteps([[toLog([first, second, first])]]);
  expect(steps.map(({ tokens }) => tokens?.output ?? null)).toEqual([20, null]);
});

test("a failed or denied edit changed no file, and a denied one is no error", async () => {
  const edit = (id: string, tool: string): Row =>
    toolRow(id, at(0), tool, "Write", { file_path: "a.ts", content: "x" });
  const denied = { toolDenialKind: "user-rejected" };
  const steps = await replaySteps([
    [
      toLog([
        edit("t1", "a"),
        resultRow("r1", at(1), "a", true),
        edit("t2", "b"),
        resultRow("r2", at(2), "b", true, denied),
      ]),
    ],
  ]);
  expect(steps.map(({ kind }) => kind)).toEqual(["edit", "edit", "error"]);
  expect(steps.flatMap(({ filesChanged }) => filesChanged)).toEqual([]);
});

test("redacts before cutting, so half a secret never shows", async () => {
  const key = `sk-ant-api03-${randomText(90)}`;
  for (const before of [1960, 1985, 1995]) {
    const text = `${"x ".repeat(before / 2)}${key} ${"y ".repeat(500)}`;
    const [step] = await replaySteps([[toLog([promptRow("p", at(0), text)])]]);
    expect(step?.detail).toHaveLength(2000);
    expect(step?.detail).not.toContain("sk-ant");
  }
});

test("survives empty, broken and half-written logs", async () => {
  expect(await replaySteps([])).toEqual([]);
  const broken = [
    "{bad json",
    "[]",
    '{"type":"user","uuid":"x","timestamp":"2026-01-05T00:00:00Z","message":null}',
    '{"type":"assistant","uuid":"y","timestamp":"2026-01-05T00:00:00Z","message":{"content":[{"type":"tool_use","input":7},null]}}',
  ].join("\n");
  const rows = toLog([promptRow("p1", at(0), "ok")]);
  const steps = await replaySteps([
    [],
    [encode(`${broken}\n`), rows, encode('{"type":"user"')],
  ]);
  expect(steps.map(({ title }) => title)).toEqual(["Tool", "ok"]);
});

test("finds one prompt by its id", async () => {
  const log = toLog([
    promptRow("p1", at(0), "first"),
    promptRow("p2", at(1), `use\n ghp_${randomText(36)}`),
  ]);
  expect(await findPrompt([log], "p2")).toBe("use [hidden:github-token]");
  expect(await findPrompt([log], "p3")).toBeNull();
});
