import { asCount, asRecord, asString, asTime, type Json } from "./json.js";
import { EMPTY_CARRY, MAX_ROW_BYTES, splitRows } from "./lines.js";
import { beginsStep, partsOf, type RowPart } from "./parts.js";
import {
  blocksOf,
  changedFile,
  readRow,
  replyTokens,
  searchable,
  sideText,
  textOf,
  typedTexts,
  wasDenied,
  withoutTags,
  type LogRow,
} from "./rows.js";
import { redact } from "./redact.js";
import { maskedSecrets, secretKey, type MaskedSecret } from "./secrets.js";
import { isTestPath } from "./testValues.js";
import { IDLE_MS, type Span } from "./spans.js";
import { rowKey, type StepRef, type StepRow } from "./stepIndex.js";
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

/** A secret that was found in one row. */
export interface HiddenSecret extends MaskedSecret {
  readonly id: string;
  readonly at: number;
  /** The replay step that shows it, or null before the first step. */
  readonly step: StepRef | null;
  /** Whether a tool read or wrote it in a test folder or test file. */
  readonly inTestFile: boolean;
}

interface OpenTool {
  readonly name: string;
  readonly step: StepRef;
  readonly inTestFile: boolean;
}

/** Everything kept from one log file. It is plain JSON and holds no prompt text or code. */
export interface FileSummary {
  readonly sessionId: string;
  readonly folder: string;
  /** The log file, as its path inside the projects folder. */
  readonly file: string;
  readonly cwds: readonly (readonly [cwd: string, rows: number])[];
  readonly spans: readonly Span[];
  readonly calls: readonly Call[];
  readonly prompts: readonly Prompt[];
  readonly errors: readonly SessionError[];
  readonly limits: readonly LimitHit[];
  readonly secrets: readonly HiddenSecret[];
  readonly filesTouched: readonly string[];
  readonly steps: readonly StepRow[];
  /** Tool calls still waiting for a result. */
  readonly openTools: readonly (readonly [id: string, tool: OpenTool])[];
  readonly streaks: readonly (readonly [tool: string, failures: number])[];
  readonly skippedRows: number;
}

export const emptySummary = (
  sessionId: string,
  folder: string,
  file: string,
): FileSummary => ({
  sessionId,
  folder,
  file,
  cwds: [],
  spans: [],
  calls: [],
  prompts: [],
  errors: [],
  limits: [],
  secrets: [],
  filesTouched: [],
  steps: [],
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
  readonly secrets: HiddenSecret[];
  readonly filesTouched: Set<string>;
  readonly steps: StepRow[];
  readonly openTools: Map<string, OpenTool>;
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

/** Longer than any path that programs can use. */
const MAX_NAME = 4096;

/** Names and paths are saved in the cache, where no secret may end up. */
const safeName = (value: unknown): string | null => {
  const name = asString(value);
  return name && redact(name).slice(0, MAX_NAME);
};

/** A part of a row, and the replay step that shows it. */
interface PlacedPart {
  readonly part: RowPart;
  readonly step: StepRef | null;
  readonly inTestFile: boolean;
}

const toolInTestFile = (tool: Json): boolean => {
  const input = asRecord(tool["input"]);
  const path = asString(input["file_path"]) ?? asString(input["path"]);
  return path !== null && isTestPath(path);
};

function lastStep({ steps }: Draft): StepRef | null {
  const last = steps.at(-1);
  return last ? [last[1], last[2] - 1] : null;
}

function placeParts(draft: Draft, row: LogRow): PlacedPart[] {
  const key = rowKey(row.id);
  let steps = 0;
  const placed = partsOf(row).map((part): PlacedPart => {
    if (part.kind === "result") {
      const id = safeName(part.result["tool_use_id"]) ?? "";
      const tool = draft.openTools.get(id);
      const inTestFile = tool?.inTestFile ?? false;
      if (!beginsStep(part))
        return { part, step: tool?.step ?? lastStep(draft), inTestFile };
      steps += 1;
      return { part, step: [key, steps - 1], inTestFile };
    }
    steps += 1;
    const inTestFile = part.kind === "tool" && toolInTestFile(part.tool);
    return { part, step: [key, steps - 1], inTestFile };
  });
  if (steps > 0) draft.steps.push([row.at, key, steps]);
  return placed;
}

function partText(part: RowPart): string {
  if (part.kind === "tool") return searchable(part.tool["input"]);
  return part.kind === "result" ? textOf(part.result["content"]) : part.text;
}

/** A whole file of secrets has fewer. A row with more is made to fill memory and the page. */
const MAX_ROW_SECRETS = 500;

/** Notes every secret in a row, also those that only its details hold. */
function addSecrets(
  draft: Draft,
  row: LogRow,
  parts: readonly PlacedPart[],
  before: StepRef | null,
): void {
  const found = new Map<string, HiddenSecret>();
  const add = (
    secret: MaskedSecret,
    step: StepRef | null,
    inTestFile: boolean,
  ): void => {
    const key = secretKey(secret);
    const known = found.get(key);
    if (!known && found.size >= MAX_ROW_SECRETS) return;
    found.set(key, {
      ...secret,
      id: `${row.id}:${key}`,
      at: row.at,
      count: secret.count + (known?.count ?? 0),
      step: known ? known.step : step,
      test: known && known.test !== secret.test ? null : secret.test,
      inTestFile: inTestFile && (known?.inTestFile ?? true),
    });
  };
  for (const { part, step, inTestFile } of parts)
    for (const secret of maskedSecrets(partText(part)))
      add(secret, step, inTestFile);
  // Details mostly repeat what is shown, so what is known by now is not counted again.
  const isKnown = new Set(found.keys());
  for (const secret of maskedSecrets(sideText(row)))
    if (!isKnown.has(secretKey(secret)))
      add(secret, parts[0] ? parts[0].step : before, false);
  // One at a time, because a call with too many arguments fails.
  for (const secret of found.values()) draft.secrets.push(secret);
}

function addAssistantRow(
  draft: Draft,
  logRow: LogRow,
  parts: readonly PlacedPart[],
): void {
  const { id, at, json: row } = logRow;
  if (row["error"] === "rate_limit") {
    const quota = asRecord(row["quotaLimits"]);
    draft.limits.push({
      at,
      type: safeName(quota["rateLimitType"]) ?? "unknown",
      resetsAt: asTime(asCount(quota["resetsAt"]) * 1000),
    });
    return;
  }
  if (row["isApiErrorMessage"] === true) {
    draft.errors.push({ id, at, tool: null, streak: 0 });
    return;
  }
  const message = asRecord(row["message"]);
  const callId = safeName(message["id"]);
  const model = safeName(message["model"]);
  if (!callId || !model || model === "<synthetic>") return;

  let toolCalls = 0;
  for (const { part, step } of parts) {
    if (part.kind !== "tool") continue;
    const { tool } = part;
    toolCalls += 1;
    const toolId = safeName(tool["id"]);
    const name = safeName(tool["name"]);
    if (!toolId || !name || !step) continue;
    draft.openTools.set(toolId, {
      name,
      step,
      inTestFile: toolInTestFile(tool),
    });
    const file = changedFile(tool);
    if (file) draft.filesTouched.add(redact(file).slice(0, MAX_NAME));
  }
  const known = draft.calls.get(callId);
  draft.calls.set(callId, {
    id: callId,
    at: known?.at ?? at,
    model,
    tokens: known?.tokens ?? replyTokens(logRow),
    toolCalls: (known?.toolCalls ?? 0) + toolCalls,
    plugin: known?.plugin ?? safeName(row["attributionPlugin"]),
  });
}

function addToolResults(draft: Draft, row: LogRow, results: Json[]): void {
  for (const result of results) {
    const toolId = safeName(result["tool_use_id"]) ?? "";
    const tool = draft.openTools.get(toolId)?.name ?? "unknown";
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
  const before = lastStep(draft);
  const parts = placeParts(draft, row);
  addSecrets(draft, row, parts, before);
  if (row.type === "attachment") return;
  addActivity(draft, row.at);
  const cwd = safeName(row.json["cwd"]);
  if (cwd) draft.cwds.set(cwd, (draft.cwds.get(cwd) ?? 0) + 1);
  if (row.type === "assistant") addAssistantRow(draft, row, parts);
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
    steps: [...previous.steps],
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
    file: previous.file,
    cwds: [...draft.cwds],
    spans: draft.spans,
    calls: [...draft.calls.values()],
    prompts: draft.prompts,
    errors: draft.errors,
    limits: draft.limits,
    secrets: draft.secrets,
    filesTouched: [...draft.filesTouched],
    steps: draft.steps,
    openTools: [...draft.openTools],
    streaks: [...draft.streaks],
    skippedRows: draft.skippedRows,
  };
  return { summary, consumed: read - carry.size };
}
