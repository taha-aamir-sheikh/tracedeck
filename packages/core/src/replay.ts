import { asRecord, asRecords, asString, type Json } from "./json.js";
import { rowsIn } from "./lines.js";
import { redact } from "./redact.js";
import { iso } from "./reportQuery.js";
import {
  blocksOf,
  changedFile,
  readRow,
  replyTokens,
  typedTexts,
  wasDenied,
  withoutTags,
  type LogRow,
} from "./rows.js";
import type { Tokens } from "./tokens.js";

type LogBytes = AsyncIterable<Uint8Array> | Iterable<Uint8Array>;

type StepKind =
  "prompt" | "read" | "edit" | "command" | "tool" | "error" | "reply";

export interface ReplayStep {
  readonly at: string;
  readonly kind: StepKind;
  readonly title: string;
  readonly detail: string;
  readonly filesChanged: readonly string[];
  /** Usage of the reply that this step began, so adding up all steps counts each reply once. */
  readonly tokens: Tokens | null;
}

interface StepDraft {
  readonly at: number;
  readonly kind: StepKind;
  readonly tool: string;
  readonly title: string;
  detail: string;
  filesChanged: readonly string[];
  readonly tokens: Tokens | null;
}

const MAX_DETAIL = 2000;
const MAX_TITLE = 120;
const MAX_PATH = 500;
/** An input and an output of these sizes fit in one detail together. */
const MAX_TOOL_INPUT = 990;
const LARGE_OUTPUT = 1000;

const READ_TOOLS = new Set(["Read", "Grep", "Glob", "LS", "NotebookRead"]);
const COMMAND_TOOLS = new Set(["Bash", "PowerShell"]);
/** Inputs that say best what a tool call is about, in this order. */
const TARGETS = [
  "description",
  "file_path",
  "notebook_path",
  "pattern",
  "path",
  "command",
  "query",
  "url",
];
const CONTENTS = ["command", "new_string", "content", "new_source"];

/** Redacts before cutting, because half a secret would no longer be recognized. */
function shorten(text: string, max: number): string {
  const safe = redact(text);
  return safe.length > max ? `${safe.slice(0, max - 3)}...` : safe;
}

const oneLine = (text: string, max: number): string =>
  shorten(withoutTags(redact(text)).replace(/\s+/g, " ").trim(), max);

function firstString(record: Json, names: readonly string[]): string | null {
  for (const name of names) {
    const value = asString(record[name]);
    if (value) return value;
  }
  return null;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  return asRecords(content)
    .flatMap((block) => asString(block["text"]) ?? [])
    .join("\n");
}

function outputDetail(text: string): string {
  if (text.length <= LARGE_OUTPUT) return shorten(text, LARGE_OUTPUT);
  const lines = text.split("\n").length.toLocaleString("en-US");
  const characters = text.length.toLocaleString("en-US");
  return `Output: ${lines} lines, ${characters} characters (not shown)`;
}

function kindOf(name: string, file: string | null): StepKind {
  if (file !== null) return "edit";
  if (READ_TOOLS.has(name)) return "read";
  return COMMAND_TOOLS.has(name) ? "command" : "tool";
}

/** Collects the steps of one session, whose rows can come from several files. */
class Timeline {
  readonly steps: StepDraft[] = [];
  readonly #seenRows = new Set<string>();
  readonly #countedReplies = new Set<string>();
  readonly #openTools = new Map<string, StepDraft>();

  add(row: LogRow): void {
    if (this.#seenRows.has(row.id)) return;
    this.#seenRows.add(row.id);
    if (row.type === "user") this.#addUserRow(row);
    if (row.type === "assistant") this.#addAssistantRow(row);
  }

  #push(
    row: LogRow,
    kind: StepKind,
    title: string,
    more: Partial<StepDraft> = {},
  ): StepDraft {
    const prefix = row.json["isSidechain"] === true ? "Subagent: " : "";
    const step: StepDraft = {
      at: row.at,
      kind,
      tool: "",
      title: oneLine(`${prefix}${title}`, MAX_TITLE),
      detail: "",
      filesChanged: [],
      tokens: null,
      ...more,
    };
    this.steps.push(step);
    return step;
  }

  #addUserRow(row: LogRow): void {
    const results = blocksOf(row, "tool_result");
    for (const result of results) this.#addResult(row, result);
    const text = typedTexts(row)?.join("\n");
    if (text && results.length === 0)
      this.#push(row, "prompt", text, { detail: shorten(text, MAX_DETAIL) });
  }

  #addResult(row: LogRow, result: Json): void {
    const output = textOf(result["content"]);
    const step = this.#openTools.get(asString(result["tool_use_id"]) ?? "");
    const failed = result["is_error"] === true;
    if (failed && step) step.filesChanged = [];
    if (failed && !wasDenied(row)) {
      this.#push(row, "error", `${step?.tool ?? "Tool"} failed`, {
        detail: shorten(output, MAX_DETAIL),
      });
    } else if (step) {
      step.detail = [step.detail, outputDetail(output)]
        .filter(Boolean)
        .join("\n\n");
    }
  }

  #addAssistantRow(row: LogRow): void {
    const message = asRecord(row.json["message"]);
    const text = textOf(message["content"]);
    if (row.json["isApiErrorMessage"] === true) {
      const limited = row.json["error"] === "rate_limit";
      this.#push(row, "error", limited ? "Plan limit reached" : "API error", {
        detail: shorten(text, MAX_DETAIL),
      });
      return;
    }
    if (message["model"] === "<synthetic>") return;
    if (text) {
      this.#push(row, "reply", text, {
        detail: shorten(text, MAX_DETAIL),
        tokens: this.#newTokens(row),
      });
    }
    for (const tool of blocksOf(row, "tool_use")) this.#addTool(row, tool);
  }

  #addTool(row: LogRow, tool: Json): void {
    const name = asString(tool["name"]) ?? "Tool";
    const input = asRecord(tool["input"]);
    const file = changedFile(tool);
    const target = firstString(input, TARGETS) ?? "";
    const detail = firstString(input, CONTENTS) ?? JSON.stringify(input);
    const step = this.#push(row, kindOf(name, file), `${name} ${target}`, {
      tool: name,
      detail: shorten(detail, MAX_TOOL_INPUT),
      filesChanged: file ? [shorten(file, MAX_PATH)] : [],
      tokens: this.#newTokens(row),
    });
    const id = asString(tool["id"]);
    if (id) this.#openTools.set(id, step);
  }

  #newTokens(row: LogRow): Tokens | null {
    const id = asString(asRecord(row.json["message"])["id"]);
    if (!id || this.#countedReplies.has(id)) return null;
    this.#countedReplies.add(id);
    return replyTokens(row);
  }
}

/** Reads a session's logs into ordered steps. All text is redacted and shortened. */
export async function replaySteps(
  files: Iterable<LogBytes>,
): Promise<ReplayStep[]> {
  const timeline = new Timeline();
  for (const file of files) {
    for await (const bytes of rowsIn(file)) {
      const row = readRow(bytes);
      if (row && row !== "other") timeline.add(row);
    }
  }
  return timeline.steps
    .sort((a, b) => a.at - b.at)
    .map(({ at, kind, title, detail, filesChanged, tokens }) => ({
      at: iso(at),
      kind,
      title,
      detail,
      filesChanged,
      tokens,
    }));
}

/** Finds a prompt by its row id and gives it as one short, redacted line. */
export async function findPrompt(
  file: LogBytes,
  id: string,
): Promise<string | null> {
  for await (const bytes of rowsIn(file)) {
    // Parsing is slow and prompts are rare, so first check that the id is there at all.
    const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
    if (!raw.includes(id)) continue;
    const row = readRow(bytes);
    if (row && row !== "other" && row.id === id)
      return oneLine(typedTexts(row)?.join(" ") ?? "", MAX_TITLE);
  }
  return null;
}
