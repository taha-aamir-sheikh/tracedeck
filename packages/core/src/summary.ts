import {
  asCount,
  asRecord,
  asRecords,
  asString,
  asTime,
  isRecord,
  type Json,
} from "./json.js";
import { EMPTY_CARRY, MAX_ROW_BYTES, splitRows } from "./lines.js";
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
  readonly filesTouched: Set<string>;
  readonly openTools: Map<string, string>;
  readonly streaks: Map<string, number>;
  skippedRows: number;
}

const ROW_TYPES = new Set(["user", "assistant", "system"]);
const FILE_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);
const NOT_TYPED =
  /^\s*(?:<(?:command-name|local-command|task-notification)|\[Request interrupted)/;
const TAG = /<\/?[a-z][^<>]*>/g;

const decoder = new TextDecoder();

/** Skips rows of other types by their first bytes, because some are megabytes long. */
function isOtherType(row: Uint8Array): boolean {
  const type = /^\{"type":"([\w-]+)"/.exec(
    decoder.decode(row.subarray(0, 64)),
  )?.[1];
  return type !== undefined && !ROW_TYPES.has(type);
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

function readTokens(usage: Json): Tokens {
  const cacheWrite = asCount(usage["cache_creation_input_tokens"]);
  const cacheWrite1h = asCount(
    asRecord(usage["cache_creation"])["ephemeral_1h_input_tokens"],
  );
  return {
    input: asCount(usage["input_tokens"]),
    output: asCount(usage["output_tokens"]),
    cacheWrite,
    cacheWrite1h: Math.min(cacheWrite1h, cacheWrite),
    cacheRead: asCount(usage["cache_read_input_tokens"]),
  };
}

function addAssistantRow(
  draft: Draft,
  row: Json,
  id: string,
  at: number,
): void {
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

  const tools = asRecords(message["content"]).filter(
    (block) => block["type"] === "tool_use",
  );
  for (const tool of tools) {
    const toolId = asString(tool["id"]);
    const name = asString(tool["name"]);
    if (!toolId || !name) continue;
    draft.openTools.set(toolId, name);
    const input = asRecord(tool["input"]);
    const file =
      asString(input["file_path"]) ?? asString(input["notebook_path"]);
    if (file && FILE_TOOLS.has(name)) draft.filesTouched.add(file);
  }
  const known = draft.calls.get(callId);
  draft.calls.set(callId, {
    id: callId,
    at: known?.at ?? at,
    model,
    tokens: known?.tokens ?? readTokens(asRecord(message["usage"])),
    toolCalls: (known?.toolCalls ?? 0) + tools.length,
    plugin: known?.plugin ?? asString(row["attributionPlugin"]),
  });
}

function addToolResults(
  draft: Draft,
  row: Json,
  results: Json[],
  id: string,
  at: number,
): void {
  for (const result of results) {
    const toolId = asString(result["tool_use_id"]) ?? "";
    const tool = draft.openTools.get(toolId) ?? "unknown";
    draft.openTools.delete(toolId);
    if (result["is_error"] !== true) {
      draft.streaks.delete(tool);
    } else if (row["toolDenialKind"] === undefined) {
      // A denied or cancelled call says nothing about whether the tool works.
      const streak = (draft.streaks.get(tool) ?? 0) + 1;
      draft.streaks.set(tool, streak);
      draft.errors.push({ id: `${id}:${toolId}`, at, tool, streak });
    }
  }
}

function countWords(texts: readonly string[]): number {
  return texts
    .filter((text) => !text.startsWith("<ide_"))
    .reduce(
      (total, text) =>
        total + (text.replace(TAG, " ").match(/\S+/g)?.length ?? 0),
      0,
    );
}

function addUserRow(draft: Draft, row: Json, id: string, at: number): void {
  const content = asRecord(row["message"])["content"];
  const blocks: Json[] =
    typeof content === "string"
      ? [{ type: "text", text: content }]
      : asRecords(content);
  const results = blocks.filter((block) => block["type"] === "tool_result");
  if (results.length > 0) {
    addToolResults(draft, row, results, id, at);
    return;
  }
  if (
    row["isMeta"] === true ||
    row["isSidechain"] === true ||
    row["isCompactSummary"] === true
  ) {
    return;
  }
  const texts = blocks.flatMap((block) => asString(block["text"]) ?? []);
  const origin = asString(asRecord(row["origin"])["kind"]);
  // Rows without an origin also hold built-in commands and notices, marked only by their text.
  const typed =
    origin === null
      ? !texts.some((text) => NOT_TYPED.test(text))
      : origin === "human";
  if (typed && blocks.length > 0)
    draft.prompts.push({ id, at, words: countWords(texts) });
}

function parseRow(bytes: Uint8Array): Json | null {
  try {
    const row: unknown = JSON.parse(decoder.decode(bytes));
    return isRecord(row) ? row : null;
  } catch {
    return null;
  }
}

function addRow(draft: Draft, bytes: Uint8Array): void {
  if (isOtherType(bytes)) return;
  const row = parseRow(bytes);
  if (!row) {
    draft.skippedRows += 1;
    return;
  }
  const type = asString(row["type"]);
  if (!type || !ROW_TYPES.has(type)) return;
  const at = asTime(Date.parse(asString(row["timestamp"]) ?? ""));
  const id = asString(row["uuid"]);
  if (at === null || !id) {
    draft.skippedRows += 1;
    return;
  }
  addActivity(draft, at);
  const cwd = asString(row["cwd"]);
  if (cwd) draft.cwds.set(cwd, (draft.cwds.get(cwd) ?? 0) + 1);
  if (type === "assistant") addAssistantRow(draft, row, id, at);
  if (type === "user") addUserRow(draft, row, id, at);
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
    filesTouched: [...draft.filesTouched],
    openTools: [...draft.openTools],
    streaks: [...draft.streaks],
    skippedRows: draft.skippedRows,
  };
  return { summary, consumed: read - carry.size };
}
