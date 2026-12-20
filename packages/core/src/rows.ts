import {
  asCount,
  asRecord,
  asRecords,
  asString,
  asTime,
  isRecord,
  isTooDeep,
  type Json,
} from "./json.js";
import { redact } from "./redact.js";
import type { Tokens } from "./tokens.js";

const ROW_TYPES = ["user", "assistant", "system", "attachment"] as const;

/** A dated log row of a type that TraceDeck reads. */
export interface LogRow {
  readonly type: (typeof ROW_TYPES)[number];
  readonly id: string;
  readonly at: number;
  readonly json: Json;
}

const FILE_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);
const NOT_TYPED =
  /^\s*(?:<(?:command-name|local-command|task-notification)|\[Request interrupted)/;

const decoder = new TextDecoder();

const rowType = (type: string | null | undefined): LogRow["type"] | undefined =>
  ROW_TYPES.find((known) => known === type);

/** Skips rows of other types by their first bytes, because some are megabytes long. */
function isOtherType(row: Uint8Array): boolean {
  const type = /^\{"type":"([\w-]+)"/.exec(
    decoder.decode(row.subarray(0, 64)),
  )?.[1];
  return type !== undefined && !rowType(type);
}

function parseJson(bytes: Uint8Array): Json | null {
  try {
    const row: unknown = JSON.parse(decoder.decode(bytes));
    return isRecord(row) ? row : null;
  } catch {
    return null;
  }
}

/** Gives "other" for rows of types that are not read, and null for broken rows. */
export function readRow(bytes: Uint8Array): LogRow | "other" | null {
  if (isOtherType(bytes)) return "other";
  const json = parseJson(bytes);
  if (!json || isTooDeep(json)) return null;
  const type = rowType(asString(json["type"]));
  if (!type) return "other";
  const at = asTime(Date.parse(asString(json["timestamp"]) ?? ""));
  const id = asString(json["uuid"]);
  // Ids are saved in the cache and used to find rows again, so one with a secret is no id.
  return at === null || !id || redact(id) !== id
    ? null
    : { type, id, at, json };
}

const messageBlocks = (row: LogRow): Json[] => {
  const content = asRecord(row.json["message"])["content"];
  return typeof content === "string"
    ? [{ type: "text", text: content }]
    : asRecords(content);
};

export const blocksOf = (row: LogRow, type: string): Json[] =>
  messageBlocks(row).filter((block) => block["type"] === type);

/** The file that a tool call changes, if any. */
export function changedFile(tool: Json): string | null {
  if (!FILE_TOOLS.has(asString(tool["name"]) ?? "")) return null;
  const input = asRecord(tool["input"]);
  return asString(input["file_path"]) ?? asString(input["notebook_path"]);
}

/** A denied or cancelled call says nothing about whether the tool works. */
export const wasDenied = ({ json }: LogRow): boolean =>
  json["toolDenialKind"] !== undefined;

/** The texts of a prompt that a person typed, or null for every other `user` row. */
export function typedTexts(row: LogRow): string[] | null {
  const { json } = row;
  const blocks = messageBlocks(row);
  if (
    json["isMeta"] === true ||
    json["isSidechain"] === true ||
    json["isCompactSummary"] === true ||
    blocks.length === 0
  ) {
    return null;
  }
  const texts = blocks.flatMap((block) => asString(block["text"]) ?? []);
  const origin = asString(asRecord(json["origin"])["kind"]);
  // Rows without an origin also hold built-in commands and notices, marked only by their text.
  const typed =
    origin === null
      ? !texts.some((text) => NOT_TYPED.test(text))
      : origin === "human";
  return typed ? texts.filter((text) => !text.startsWith("<ide_")) : null;
}

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  return asRecords(content)
    .flatMap((block) => asString(block["text"]) ?? [])
    .join("\n");
}

/** Images as text. They hold no secrets that could be found, and fill most of some logs. */
const isImageData = (name: string, value: unknown): boolean =>
  (name === "data" || name === "base64") &&
  typeof value === "string" &&
  value.length > 5000;

/** A logged value as text, to search it. */
export const searchable = (value: unknown): string =>
  JSON.stringify(value ?? "", (name, item: unknown) =>
    isImageData(name, item) ? "" : item,
  );

/** Text that comes with a row but is not shown in the replay, such as an attached file. */
export function sideText(row: LogRow): string {
  const isResult = blocksOf(row, "tool_result").length > 0;
  return searchable([
    row.json["toolUseResult"],
    row.json["attachment"],
    row.json["content"],
    row.type === "user" && !isResult
      ? asRecord(row.json["message"])["content"]
      : blocksOf(row, "thinking").map((block) => block["thinking"]),
  ]);
}

/** The usage logged with a reply. Every row of one reply repeats it. */
export function replyTokens({ json }: LogRow): Tokens {
  const usage = asRecord(asRecord(json["message"])["usage"]);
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

export const withoutTags = (text: string): string =>
  text.replace(/<\/?[a-z][^<>]*>/g, " ");
