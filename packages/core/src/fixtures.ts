import type { Call, FileSummary } from "./summary.js";
import { emptySummary, summarize } from "./summary.js";
import { NO_TOKENS, type Tokens } from "./tokens.js";

/** Made-up log rows for tests, with the shapes described in docs/log-format.md. */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** A Monday. */
export const MONDAY = Date.UTC(2026, 0, 5);

/** True in the perf job (PERF=1), which checks the strict speed budgets. */
export const PERF_RUN = Boolean(process.env["PERF"]);

/** A speed budget in ms: strict in a perf run, 5 times as long elsewhere, as shared and busy machines run slow. */
export const budget = (ms: number): number => (PERF_RUN ? ms : ms * 5);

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
  const file = `-work-shop/${sessionId}.jsonl`;
  const empty = emptySummary(sessionId, "-work-shop", file);
  return (await summarize(empty, [toLog(rows)])).summary;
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

/** A session with the same text in every place where a log can hold text. */
export function rowsHolding(text: string, at = MONDAY): Row[] {
  const place = { cwd: `/work/${text}`, sessionId: text };
  const result = resultRow("result", at + 4000, "t1", false);
  const asOutput = {
    content: [
      {
        type: "tool_result",
        tool_use_id: "t1",
        is_error: false,
        content: text,
      },
    ],
  };
  const patch = { oldStart: 1, newStart: 1, lines: [`-${text}`, `+${text}`] };
  const edit = toolRow("edit", at + 3000, "t1", "Edit", {
    file_path: `/work/${text}/${text}.ts`,
    old_string: text,
    new_string: `${text} again`,
  });
  const other = toolRow("other", at + 5000, "t2", text, { [text]: text });
  const reply = replyRow("reply", at + 1000, "m1", { attributionPlugin: text });
  const message = { ...(reply["message"] as Row), model: text };
  const limit = limitRow("limit", at + 7000, text, at + HOUR);
  const rows: Row[] = [
    promptRow("prompt", at, text),
    {
      ...reply,
      message: { ...message, content: [{ type: "text", text }] },
    },
    {
      ...promptRow("file", at + 2000, ""),
      type: "attachment",
      attachment: { text },
    },
    edit,
    {
      ...result,
      message: asOutput,
      toolUseResult: { structuredPatch: [patch] },
    },
    other,
    ...[1, 2, 3, 4].flatMap((count) => [
      toolRow(`run${count}`, at + 6000 + count * 10, `c${count}`, "Bash", {
        command: text,
        description: text,
      }),
      {
        ...resultRow(`fail${count}`, at + 6005 + count * 10, `c${count}`, true),
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: `c${count}`,
              is_error: true,
              content: text,
            },
          ],
        },
      },
    ]),
    {
      ...limit,
      message: {
        ...(limit["message"] as Row),
        content: [{ type: "text", text }],
      },
    },
  ];
  return rows.map((row) => ({ ...row, ...place }));
}

/** Made-up random-looking text. Whole fake keys in source would trip secret scanners. */
export const randomText = (length: number): string =>
  "a7Kq9ZxR2mVb4TnW8sYp3LdF6hGcJ5tE".repeat(80).slice(0, length);

/** One fake secret per type: the text it appears in, and the part that must disappear. */
export const SECRETS: readonly {
  readonly name: string;
  readonly type: string;
  readonly text: string;
  readonly secret: string;
}[] = [
  ["AWS key id", "aws-key", "AKIA" + randomText(16).toUpperCase()],
  ["GitHub token", "github-token", `ghp_${randomText(36)}`],
  ["GitHub fine-grained token", "github-token", `github_pat_${randomText(82)}`],
  ["Anthropic key", "anthropic-key", `sk-ant-api03-${randomText(93)}`],
  ["OpenAI project key", "openai-key", `sk-proj-${randomText(80)}`],
  ["OpenAI key", "openai-key", `sk-${randomText(48)}`],
  ["Stripe key", "stripe-key", `sk_live_${randomText(24)}`],
  ["Stripe webhook secret", "stripe-key", `whsec_${randomText(32)}`],
  ["Slack token", "slack-token", `xoxb-123456789012-${randomText(24)}`],
  ["npm token", "npm-token", `npm_${randomText(36)}`],
  ["Google API key", "google-key", `AIza${randomText(35)}`],
  ["JWT", "jwt", `eyJ${randomText(30)}.eyJ${randomText(60)}.${randomText(43)}`],
  [
    "private key block",
    "private-key",
    `-----BEGIN RSA PRIVATE KEY-----\n${randomText(64)}\n${randomText(40)}\n-----END RSA PRIVATE KEY-----`,
  ],
  [
    "Authorization header",
    "auth-header",
    randomText(40),
    (secret: string) => `curl -H "Authorization: Bearer ${secret}" localhost`,
  ],
  [
    "bearer token",
    "auth-header",
    randomText(40),
    (secret: string) => `sent bearer ${secret} again`,
  ],
  [
    "connection URL password",
    "url-password",
    "hunter2",
    (secret: string) => `postgres://admin:${secret}@db.internal:5432/shop`,
  ],
  [
    "connection string password",
    "connection-password",
    "hunter2",
    (secret: string) => `Server=db;User Id=admin;Password=${secret};Pool=5`,
  ],
  [
    "database command password",
    "connection-password",
    "hunter22",
    (secret: string) => `mysql -uroot -p${secret} shop`,
  ],
  [
    "known key behind a secret's name",
    "openai-key",
    `sk-proj-${randomText(80)}`,
    (secret: string) => `OPENAI_API_KEY=${secret}`,
  ],
  [
    "env value",
    "secret",
    randomText(24),
    (secret: string) => `DB_PASSWORD=${secret}`,
  ],
  [
    "JSON token",
    "secret",
    randomText(32),
    (secret: string) => `{"token": "${secret}", "page": 2}`,
  ],
].map((row) => {
  const [name, type, secret, around] = row as [
    string,
    string,
    string,
    ((secret: string) => string)?,
  ];
  return { name, type, secret, text: around?.(secret) ?? `use ${secret} now` };
});

/**
 * A session with a night in the middle: 20 minutes in the evening, then 13 minutes after
 * `morning`, in which two subagents work at the same time.
 */
export const OVERNIGHT = {
  id: "00000000-0000-4000-8000-00000000a11e",
  title: "Sort the invoices by date",
  periodMs: 13 * MINUTE,
  totalMs: 33 * MINUTE,
  logs(morning: number, cwd: string): Readonly<Record<string, Uint8Array>> {
    const evening = morning - 14 * HOUR;
    const place = { cwd, sessionId: this.id };
    const replies = (
      key: string,
      from: number,
      minutes: readonly number[],
      more: Row = {},
    ): Row[] =>
      minutes.map((minute) => ({
        ...replyRow(
          `${key}-${minute}`,
          from + minute * MINUTE,
          `${key}${minute}`,
        ),
        ...place,
        ...more,
      }));
    const aside = { isSidechain: true };
    return {
      [`${this.id}.jsonl`]: toLog([
        { ...promptRow("night-p1", evening, this.title), ...place },
        ...replies("night", evening, [4, 8, 12, 16, 20]),
        { ...promptRow("night-p2", morning, "Go on with the list"), ...place },
        ...replies("day", morning, [13]),
      ]),
      [`${this.id}/subagents/agent-a.jsonl`]: toLog(
        replies("a", morning, [1, 5, 9], aside),
      ),
      [`${this.id}/subagents/agent-b.jsonl`]: toLog(
        replies("b", morning, [2, 6, 10, 12], aside),
      ),
    };
  },
};
