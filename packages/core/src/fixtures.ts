import type { Call, FileSummary } from "./summary.js";
import { emptySummary, summarize } from "./summary.js";
import { NO_TOKENS, type Tokens } from "./tokens.js";

/** Made-up log rows for tests, with the shapes described in docs/log-format.md. */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** A Monday. */
export const MONDAY = Date.UTC(2026, 0, 5);

export type Row = Record<string, unknown>;

const base = (id: string, at: number): Row => ({
  uuid: id,
  timestamp: new Date(at).toISOString(),
  sessionId: "session-1",
  cwd: "/work/shop",
  isSidechain: false,
});

export const promptRow = (
  id: string,
  at: number,
  text: string,
  more: Row = {},
): Row => ({
  ...base(id, at),
  type: "user",
  origin: { kind: "human" },
  message: { role: "user", content: text },
  ...more,
});

export const replyRow = (
  id: string,
  at: number,
  messageId: string,
  more: Row = {},
): Row => ({
  ...base(id, at),
  type: "assistant",
  message: {
    id: messageId,
    model: "claude-opus-5-5",
    content: [],
    usage: {
      input_tokens: 10,
      output_tokens: 20,
      cache_creation_input_tokens: 300,
      cache_creation: {
        ephemeral_5m_input_tokens: 100,
        ephemeral_1h_input_tokens: 200,
      },
      cache_read_input_tokens: 4000,
    },
  },
  ...more,
});

export function toolRow(
  id: string,
  at: number,
  toolId: string,
  name: string,
  input: Row = {},
): Row {
  const row = replyRow(id, at, `message-${toolId}`);
  const message = row["message"] as Row;
  const content = [{ type: "tool_use", id: toolId, name, input }];
  return { ...row, message: { ...message, content } };
}

export const resultRow = (
  id: string,
  at: number,
  toolId: string,
  failed: boolean,
  more: Row = {},
): Row => ({
  ...base(id, at),
  type: "user",
  message: {
    role: "user",
    content: [
      {
        type: "tool_result",
        tool_use_id: toolId,
        is_error: failed,
        content: "example",
      },
    ],
  },
  ...more,
});

export const limitRow = (
  id: string,
  at: number,
  type: string,
  resetsAt: number,
): Row => ({
  ...base(id, at),
  type: "assistant",
  error: "rate_limit",
  isApiErrorMessage: true,
  quotaLimits: {
    status: "rejected",
    rateLimitType: type,
    resetsAt: resetsAt / 1000,
  },
  message: { id, model: "<synthetic>", content: [], usage: {} },
});

export const encode = (text: string): Uint8Array =>
  new TextEncoder().encode(text);

export const toLog = (rows: readonly Row[]): Uint8Array =>
  encode(rows.map((row) => `${JSON.stringify(row)}\n`).join(""));

export async function summaryOf(
  rows: readonly Row[],
  sessionId = "session-1",
): Promise<FileSummary> {
  return (await summarize(emptySummary(sessionId, "-work-shop"), [toLog(rows)]))
    .summary;
}

export const callAt = (
  at: number,
  tokens: Partial<Tokens> = {},
  more: Partial<Call> = {},
): Call => ({
  id: `call-${at}`,
  at,
  model: "claude-opus-5-5",
  tokens: { ...NO_TOKENS, ...tokens },
  toolCalls: 0,
  plugin: null,
  ...more,
});
