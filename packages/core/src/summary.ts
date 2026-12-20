import { asCount, asRecord, asString, asTime, type Json } from "./json.js";
import { EMPTY_CARRY, MAX_ROW_BYTES, splitRows } from "./lines.js";
import { countSecrets } from "./redact.js";
import {
  blocksOf,
  changedFile,
  readRow,
  replyTokens,
  shownText,
  typedTexts,
  wasDenied,
  withoutTags,
  type LogRow,
} from "./rows.js";
import { IDLE_MS, type Span } from "./spans.js";
import type { Tokens } from "./tokens.js";

/** One model reply. A reply is logged as several rows that repeat the same usage. */
export interface Call {
  readonly id: string;
  readonly at: number;
  readonly model: string;
  readonly tokens: Tokens;
  readonly toolCalls: number;
  readonly plugin: string | null;
}

export interface Prompt {
  readonly id: string;
  readonly at: number;
  readonly words: number;
}

export interface SessionError {
  readonly id: string;
  readonly at: number;
  /** The tool that failed, or null for an API error. */
  readonly tool: string | null;
  /** How many times in a row this tool had failed, counting this one. */
  readonly streak: number;
}

export interface LimitHit {
  readonly at: number;
  /** As logged, for example "five_hour" or "seven_day". */
  readonly type: string;
  readonly resetsAt: number | null;
}

/** Secrets of one type that were found in one row. The secrets themselves are not kept. */
export interface HiddenSecrets {
  readonly id: string;
  readonly at: number;
  readonly type: string;
  readonly count: number;
}

/** Everything kept from one log file. It is plain JSON and holds no prompt text or code. */
export interface FileSummary {
  readonly sessionId: string;
  readonly folder: string;
  readonly cwds: readonly (readonly [cwd: string, rows: number])[];
  readonly spans: readonly Span[];
  readonly calls: readonly Call[];
  readonly prompts: readonly Prompt[];
  readonly errors: readonly SessionError[];
  readonly limits: readonly LimitHit[];
  readonly secrets: readonly HiddenSecrets[];
  readonly filesTouched: readonly string[];
  /** Tool calls still waiting for a result, as [id, tool name]. */
  readonly openTools: readonly (readonly [id: string, tool: string])[];
  readonly streaks: readonly (readonly [tool: string, failures: number])[];
  readonly skippedRows: number;
}

export const emptySummary = (
  sessionId: string,
  folder: string,
): FileSummary => ({
  sessionId,
  folder,
  cwds: [],
  spans: [],
  calls: [],
  prompts: [],
  errors: [],
  limits: [],
  secrets: [],
  filesTouched: [],
  openTools: [],
  streaks: [],
  skippedRows: 0,
});

interface Draft {
  readonly cwds: Map<string, number>;
  readonly spans: Span[];
  readonly calls: Map<string, Call>;
  readonly prompts: Prompt[];
  readonly errors: SessionError[];
  readonly limits: LimitHit[];
  readonly secrets: HiddenSecrets[];
  readonly filesTouched: Set<string>;
  readonly openTools: Map<string, string>;
  readonly streaks: Map<string, number>;
  skippedRows: number;
}

function addActivity(draft: Draft, at: number): void {
  const last = draft.spans.at(-1);
  if (last && at >= last[0] - IDLE_MS && at <= last[1] + IDLE_MS) {
    draft.spans[draft.spans.length - 1] = [
      Math.min(last[0], at),
      Math.max(last[1], at),
    ];
  } else {
    draft.spans.push([at, at]);
  }
}

function addAssistantRow(draft: Draft, logRow: LogRow): void {
  const { id, at, json: row } = logRow;
  if (row["error"] === "rate_limit") {
    const quota = asRecord(row["quotaLimits"]);
    draft.limits.push({
      at,
      type: asString(quota["rateLimitType"]) ?? "unknown",
      resetsAt: asTime(asCount(quota["resetsAt"]) * 1000),
    });
    return;
  }
  if (row["isApiErrorMessage"] === true) {
    draft.errors.push({ id, at, tool: null, streak: 0 });
    return;
  }
  const message = asRecord(row["message"]);
  const callId = asString(message["id"]);
  const model = asString(message["model"]);
  if (!callId || !model || model === "<synthetic>") return;

  const tools = blocksOf(logRow, "tool_use");
  for (const tool of tools) {
    const toolId = asString(tool["id"]);
    const name = asString(tool["name"]);
    if (!toolId || !name) continue;
    draft.openTools.set(toolId, name);
    const file = changedFile(tool);
    if (file) draft.filesTouched.add(file);
  }
  const known = draft.calls.get(callId);
  draft.calls.set(callId, {
    id: callId,
    at: known?.at ?? at,
    model,
    tokens: known?.tokens ?? replyTokens(logRow),
    toolCalls: (known?.toolCalls ?? 0) + tools.length,
    plugin: known?.plugin ?? asString(row["attributionPlugin"]),
  });
}

function addToolResults(draft: Draft, row: LogRow, results: Json[]): void {
  for (const result of results) {
    const toolId = asString(result["tool_use_id"]) ?? "";
    const tool = draft.openTools.get(toolId) ?? "unknown";
    draft.openTools.delete(toolId);
    if (result["is_error"] !== true) {
      draft.streaks.delete(tool);
    } else if (!wasDenied(row)) {
      const streak = (draft.streaks.get(tool) ?? 0) + 1;
      draft.streaks.set(tool, streak);
      draft.errors.push({
        id: `${row.id}:${toolId}`,
        at: row.at,
        tool,
        streak,
      });
    }
  }
}

const countWords = (texts: readonly string[]): number =>
  texts.reduce(
    (total, text) => total + (withoutTags(text).match(/\S+/g)?.length ?? 0),
    0,
  );

function addUserRow(draft: Draft, row: LogRow): void {
  const results = blocksOf(row, "tool_result");
  if (results.length > 0) {
    addToolResults(draft, row, results);
    return;
  }
  const texts = typedTexts(row);
  if (texts)
    draft.prompts.push({ id: row.id, at: row.at, words: countWords(texts) });
}

function addRow(draft: Draft, bytes: Uint8Array): void {
  const row = readRow(bytes);
  if (row === "other") return;
  if (!row) {
    draft.skippedRows += 1;
    return;
  }
  addActivity(draft, row.at);
  const cwd = asString(row.json["cwd"]);
  if (cwd) draft.cwds.set(cwd, (draft.cwds.get(cwd) ?? 0) + 1);
  for (const [type, count] of countSecrets(shownText(row)))
    draft.secrets.push({ id: `${row.id}:${type}`, at: row.at, type, count });
  if (row.type === "assistant") addAssistantRow(draft, row);
  if (row.type === "user") addUserRow(draft, row);
}

/**
 * Adds log bytes to a summary and returns a new one. `consumed` counts only complete
 * rows, so the next read can start there even if the last row was half written.
 */
export async function summarize(
  previous: FileSummary,
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  maxRowBytes = MAX_ROW_BYTES,
): Promise<{ summary: FileSummary; consumed: number }> {
  const draft: Draft = {
    cwds: new Map(previous.cwds),
    spans: [...previous.spans],
    calls: new Map(previous.calls.map((call) => [call.id, call])),
    prompts: [...previous.prompts],
    errors: [...previous.errors],
    limits: [...previous.limits],
    secrets: [...previous.secrets],
    filesTouched: new Set(previous.filesTouched),
    openTools: new Map(previous.openTools),
    streaks: new Map(previous.streaks),
    skippedRows: previous.skippedRows,
  };
  let carry = EMPTY_CARRY;
  let read = 0;
  for await (const chunk of chunks) {
    const split = splitRows(carry, chunk, maxRowBytes);
    for (const row of split.rows) addRow(draft, row);
    draft.skippedRows += split.dropped;
    carry = split.carry;
    read += chunk.length;
  }
  const summary: FileSummary = {
    sessionId: previous.sessionId,
    folder: previous.folder,
    cwds: [...draft.cwds],
    spans: draft.spans,
    calls: [...draft.calls.values()],
    prompts: draft.prompts,
    errors: draft.errors,
    limits: draft.limits,
    secrets: draft.secrets,
    filesTouched: [...draft.filesTouched],
    openTools: [...draft.openTools],
    streaks: [...draft.streaks],
    skippedRows: draft.skippedRows,
  };
  return { summary, consumed: read - carry.size };
}
