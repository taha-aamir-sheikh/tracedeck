import {
  MINUTE,
  promptRow,
  randomText,
  replyRow,
  resultRow,
  toLog,
  toolRow,
  type Row,
} from "@tracedeck/core/fixtures";

const CLIENT = "src/refunds/client.ts";
const CLIENT_TEST = "src/refunds/client.test.ts";

const TIMEOUT_PATCH = {
  oldStart: 18,
  oldLines: 12,
  newStart: 18,
  newLines: 17,
  lines: [
    " export async function refund(order: Order, cents: number) {",
    "-  const response = await post(`/refunds/${order.id}`, { cents });",
    "-  return response.json();",
    "+  const key = `refund-${order.id}-${cents}`;",
    "+  const response = await post(`/refunds/${order.id}`, { cents }, {",
    "+    timeoutMs: cents > REVIEW_FROM ? 30_000 : 5_000,",
    '+    headers: { "Idempotency-Key": key },',
    "+  });",
    "+  if (!response.ok) throw new RefundError(order.id, response.status);",
    "+  return (await response.json()) as Refund;",
    " }",
    " ",
    " export async function refundStatus(id: string) {",
  ],
};

const IMPORT_PATCH = {
  oldStart: 1,
  oldLines: 3,
  newStart: 1,
  newLines: 5,
  lines: [
    ' import { post } from "../http";',
    '-import type { Order } from "../orders";',
    '+import type { Order, Refund } from "../orders";',
    '+import { RefundError } from "./errors";',
    " ",
    "+/** Larger refunds wait for a review by the bank. */",
    "+const REVIEW_FROM = 50_000;",
  ],
};

const NEW_TEST = `import { expect, test } from "vitest";
import { refund } from "./client";

test.each([49_999, 50_001])("refunds %i cents", async (cents) => {
  await expect(refund({ id: "order-1" }, cents)).resolves.toMatchObject({
    cents,
  });
});

test("a repeated refund is sent with the same key", async () => {
  const keys = await recordKeys(() => refund({ id: "order-1" }, 100), 2);
  expect(new Set(keys).size).toBe(1);
});
`;

const FAILED_TEST = `Exit code 1
 FAIL  src/refunds/client.test.ts > refunds 50001 cents
Error: Timed out after 5000 ms
 > src/refunds/client.ts:19:26
 Tests  1 failed | 11 passed (12)`;

/** One session with every kind of step, for the replay page. All of it is made up. */
export function replayLog(id: string, root: string, start: number): Uint8Array {
  const rows: Row[] = [];
  let at = start;
  let count = 0;
  const add = (row: Row): void => {
    rows.push({ ...row, cwd: root, sessionId: id });
  };
  const withUsage = (row: Row, output: number): Row => ({
    ...row,
    message: {
      ...(row["message"] as Row),
      usage: {
        output_tokens: output,
        cache_creation_input_tokens: output * 2,
        cache_read_input_tokens: 40_000 + count * 2500,
      },
    },
  });
  const next = (seconds: number): string => {
    at += seconds * 1000;
    count += 1;
    return `${id}-${count}`;
  };
  const prompt = (text: string): void => {
    add(promptRow(next(40), at, text));
  };
  const reply = (text: string): void => {
    const key = next(12);
    const row = withUsage(replyRow(key, at, key), 700);
    const content = [{ type: "text", text }];
    add({ ...row, message: { ...(row["message"] as Row), content } });
  };
  const call = (
    name: string,
    input: Row,
    output: string,
    more: { failed?: boolean; patch?: Row; tokens?: number } = {},
  ): void => {
    const key = next(9 + (count % 4) * 7);
    const tokens = more.tokens ?? 400 + ((count * 977) % 1900);
    add(withUsage(toolRow(key, at, key, name, input), tokens));
    const result = {
      type: "tool_result",
      tool_use_id: key,
      is_error: more.failed === true,
      content: output,
    };
    const patch = more.patch
      ? { toolUseResult: { structuredPatch: [more.patch] } }
      : {};
    add({
      ...resultRow(`${key}-result`, at + 2000, key, false, patch),
      message: { role: "user", content: [result] },
    });
  };
  const read = (file: string): void => {
    call("Read", { file_path: `${root}/${file}` }, `1\t// ${file}`);
  };

  prompt(
    "Refunds over $500 time out in payments-api. Find out why, fix it and add a test.\n\nThe storefront calls it through /home/robin/acme/storefront/src/api/refunds.ts, so keep the response as it is.",
  );
  reply("I'll look at how refunds are sent and where the timeout comes from.");
  for (const file of ["http.ts", "refunds/client.ts", "refunds/errors.ts"])
    read(`src/${file}`);
  call("Grep", { pattern: "timeoutMs" }, "src/http.ts:14\nsrc/http.ts:31");
  read("src/orders/types.ts");
  reply(
    "Every request stops after 5 seconds. Refunds over $500 wait for a review by the bank, which takes longer. I'll first reproduce it.",
  );
  call("Bash", { command: "pnpm test refunds" }, FAILED_TEST, { failed: true });
  call(
    "Edit",
    { file_path: `${root}/${CLIENT}`, old_string: "", new_string: "x" },
    "Updated",
    { patch: TIMEOUT_PATCH, tokens: 4200 },
  );
  call(
    "Edit",
    { file_path: `${root}/${CLIENT}`, old_string: "", new_string: "x" },
    "Updated",
    { patch: IMPORT_PATCH },
  );
  call(
    "Write",
    { file_path: `${root}/${CLIENT_TEST}`, content: NEW_TEST },
    "Created",
    { tokens: 3100 },
  );
  call(
    "Bash",
    { command: "pnpm test refunds" },
    " Test Files  1 passed (1)\n      Tests  14 passed (14)",
  );
  call(
    "Bash",
    { command: "pnpm lint" },
    "Exit code 1\nsrc/refunds/client.test.ts\n  9:28  error  'recordKeys' is not defined  no-undef",
    { failed: true },
  );
  read("src/testing/http.ts");
  call(
    "Edit",
    {
      file_path: `${root}/${CLIENT_TEST}`,
      old_string: 'import { refund } from "./client";',
      new_string:
        'import { recordKeys } from "../testing/http";\nimport { refund } from "./client";',
    },
    "Updated",
  );
  call("Bash", { command: "pnpm lint" }, "");
  prompt(
    `Good. Check it against staging too, the key is sk_live_${randomText(24)}`,
  );
  call(
    "Bash",
    {
      command: `PAYMENTS_KEY=sk_live_${randomText(24)} pnpm staging refunds --cents 75000`,
    },
    Array.from(
      { length: 180 },
      (_line, index) =>
        `refund ${index + 1} of 180  ok  ${8 + (index % 5)}.2 s`,
    ).join("\n"),
    { tokens: 900 },
  );
  call(
    "TodoWrite",
    { todos: [{ content: "Update the changelog", status: "in_progress" }] },
    "Saved",
  );
  call(
    "Edit",
    {
      file_path: `${root}/CHANGELOG.md`,
      old_string: "## Next\n",
      new_string: "## Next\n\n- Refunds over $500 no longer time out.\n",
    },
    "Updated",
  );
  at += MINUTE;
  reply(
    "Refunds over $500 now get 30 seconds, and a repeated request no longer refunds twice. All 180 refunds on staging went through. The response is unchanged, so the storefront needs no update.",
  );
  return toLog(rows);
}
