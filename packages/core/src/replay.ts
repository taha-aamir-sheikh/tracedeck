import { loggedDiff, plannedDiff, type Diff } from "./diff.js";
import {
  excerpt,
  MAX_PATH,
  oneLine,
  shorten,
  type Excerpt,
} from "./excerpt.js";
import { asRecord, asString, type Json } from "./json.js";
import { rowsIn } from "./lines.js";
import { iso } from "./reportQuery.js";
import {
  blocksOf,
  changedFile,
  readRow,
  replyTokens,
  textOf,
  typedTexts,
  wasDenied,
  type LogRow,
} from "./rows.js";
import type { Tokens } from "./tokens.js";

type LogBytes = AsyncIterable<Uint8Array> | Iterable<Uint8Array>;

type StepKind = "prompt" | "read" | "edit" | "run" | "tool" | "error" | "reply";

interface StepContent {
  readonly kind: StepKind;
  readonly title: string;
  readonly tool: string | null;
  /** A prompt, a reply, a command, or the input of another tool. */
  readonly text: string;
  readonly output: Excerpt | null;
  /** The file that was read or edited. */
  readonly file: string | null;
  readonly diff: Diff | null;
  /** Whether the call failed or was denied. */
  readonly failed: boolean;
  /** Usage of the reply that this step began, so adding up all steps counts each reply once. */
  readonly tokens: Tokens | null;
}

export interface ReplayStep extends StepContent {
  readonly at: string;
  /** For an error: the number of the step that failed, counting from 1. */
  readonly call: number | null;
  /** For an error: the next step where the same call worked, counting from 1. */
  readonly fix: number | null;
}

type StepDraft = { -readonly [Key in keyof StepContent]: StepContent[Key] } & {
  readonly at: number;
  /** What the call works on, to find out when it worked again. */
  readonly target: string;
  worked: boolean;
  readonly cause: StepDraft | null;
};

const MAX_TEXT = 20_000;
const MAX_INPUT = 2000;
const MAX_TITLE = 120;

const SEARCH_TOOLS = new Set(["Grep", "Glob", "LS"]);
const READ_TOOLS = new Set(["Read", "NotebookRead"]);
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

function firstString(record: Json, names: readonly string[]): string | null {
  for (const name of names) {
    const value = asString(record[name]);
    if (value) return value;
  }
  return null;
}

function kindOf(name: string, editedFile: string | null): StepKind {
  if (editedFile !== null) return "edit";
  if (READ_TOOLS.has(name) || SEARCH_TOOLS.has(name)) return "read";
  return COMMAND_TOOLS.has(name) ? "run" : "tool";
}

/** Readable lines instead of JSON, where every newline and quote would be escaped. */
const inputText = (input: Json): string =>
  Object.entries(input)
    .map(
      ([name, value]) => `${name}: ${asString(value) ?? JSON.stringify(value)}`,
    )
    .join("\n");

/** "cd shop && CI=1 pnpm test --watch" starts the program "pnpm test". */
const programOf = (command: string): string =>
  command
    .slice(0, 500)
    .replace(
      /^(?:\s*(?:cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)|\w+=\S*\s))+/,
      "",
    )
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");

/** The first line that says something, because "Exit code 1" alone does not. */
function reasonOf(message: string): string {
  const lines = message.split("\n").filter((line) => line.trim() !== "");
  return lines.find((line) => !/^Exit code \d+$/.test(line)) ?? lines[0] ?? "";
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
      title: oneLine(`${prefix}${title}`, MAX_TITLE),
      tool: null,
      text: "",
      output: null,
      file: null,
      diff: null,
      failed: false,
      tokens: null,
      target: "",
      worked: false,
      cause: null,
      ...more,
    };
    this.steps.push(step);
    return step;
  }

  #addUserRow(row: LogRow): void {
    const results = blocksOf(row, "tool_result");
    for (const result of results)
      this.#addResult(row, result, results.length === 1);
    const text = typedTexts(row)?.join("\n");
    if (text && results.length === 0)
      this.#push(row, "prompt", text, { text: shorten(text, MAX_TEXT) });
  }

  #addResult(row: LogRow, result: Json, isOnly: boolean): void {
    const output = excerpt(textOf(result["content"]));
    const step = this.#openTools.get(asString(result["tool_use_id"]) ?? "");
    const failed = result["is_error"] === true;
    if (step) {
      step.failed = failed;
      step.worked = !failed;
    }
    if (failed && !wasDenied(row)) {
      const reason = reasonOf(output.head);
      this.#push(
        row,
        "error",
        `${step?.tool ?? "Tool"} failed${reason && `: ${reason}`}`,
        { output, cause: step ?? null },
      );
    } else if (step) {
      step.output = output;
      // The details are logged per row, so they fit only a row with one result.
      if (step.kind === "edit" && !failed && isOnly)
        step.diff = loggedDiff(row.json["toolUseResult"]) ?? step.diff;
    }
  }

  #addAssistantRow(row: LogRow): void {
    const message = asRecord(row.json["message"]);
    const text = textOf(message["content"]);
    if (row.json["isApiErrorMessage"] === true) {
      const limited = row.json["error"] === "rate_limit";
      this.#push(row, "error", limited ? "Plan limit reached" : "API error", {
        output: excerpt(text),
      });
      return;
    }
    if (message["model"] === "<synthetic>") return;
    if (text) {
      this.#push(row, "reply", text, {
        text: shorten(text, MAX_TEXT),
        tokens: this.#newTokens(row),
      });
    }
    for (const tool of blocksOf(row, "tool_use")) this.#addTool(row, tool);
  }

  #addTool(row: LogRow, tool: Json): void {
    const name = asString(tool["name"]) ?? "Tool";
    const input = asRecord(tool["input"]);
    const editedFile = changedFile(tool);
    const kind = kindOf(name, editedFile);
    const file =
      editedFile ?? (READ_TOOLS.has(name) ? firstString(input, TARGETS) : null);
    const command = kind === "run" ? asString(input["command"]) : null;
    const about = firstString(input, TARGETS) ?? "";
    const step = this.#push(
      row,
      kind,
      file ?? (command === null ? `${name} ${about}` : about),
      {
        tool: name,
        text: file ? "" : shorten(command ?? inputText(input), MAX_INPUT),
        file: file ? shorten(file, MAX_PATH) : null,
        diff: editedFile === null ? null : plannedDiff(input),
        tokens: this.#newTokens(row),
        target: `${kind} ${file ?? (command === null ? `${name} ${about}` : programOf(command))}`,
      },
    );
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

function toSteps(drafts: readonly StepDraft[]): ReplayStep[] {
  const numbers = new Map(drafts.map((draft, index) => [draft, index + 1]));
  const nextWorked = new Map<string, number>();
  return drafts
    .map((draft, index) => ({ draft, number: index + 1 }))
    .reverse()
    .map(({ draft, number }) => {
      const { at, target, worked, cause, ...content } = draft;
      if (worked) nextWorked.set(target, number);
      return {
        ...content,
        at: iso(at),
        call: cause ? (numbers.get(cause) ?? null) : null,
        fix: cause ? (nextWorked.get(cause.target) ?? null) : null,
      };
    })
    .reverse();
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
  return toSteps(timeline.steps.sort((a, b) => a.at - b.at));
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
