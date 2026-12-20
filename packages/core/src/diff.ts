import { asCount, asRecord, asRecords, asString, type Json } from "./json.js";
import { redactLines } from "./redact.js";

export interface DiffHunk {
  /** The first line number of each side, or null when the log does not tell. */
  readonly oldStart: number | null;
  readonly newStart: number | null;
  /** Each line starts with "+", "-" or a space. */
  readonly lines: readonly string[];
}

export interface Diff {
  readonly added: number;
  readonly removed: number;
  readonly hunks: readonly DiffHunk[];
  /** Lines left out because the diff is very long. */
  readonly hiddenLines: number;
}

const MAX_LINES = 400;
const MAX_LINE = 300;
const KEY_MARKER = "PRIVATE KEY";
/** A line from the middle of a private key, whose start and end are not part of the diff. */
const KEY_BODY = /^[+ -]\s*[A-Za-z0-9+/=]{16,}\s*$/;

const linesOf = (text: string): string[] =>
  text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/);

/** Redacts the text without its marks, because a secret can run over several lines. */
function safeLines(lines: readonly string[], holdsKey: boolean): string[] {
  const safe = redactLines(lines.map((line) => line.slice(1)));
  return lines.map((line, index) => {
    const mark = line.slice(0, 1);
    if (holdsKey && KEY_BODY.test(line)) return `${mark}[hidden:private-key]`;
    const text = safe[index] ?? "";
    return (
      mark + (text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}...` : text)
    );
  });
}

function toDiff(hunks: readonly DiffHunk[], holdsKey = false): Diff | null {
  const all = hunks.flatMap(({ lines }) => lines);
  if (all.length === 0) return null;
  let room = MAX_LINES;
  const shown: DiffHunk[] = [];
  for (const hunk of hunks) {
    if (room === 0) break;
    const lines = safeLines(hunk.lines, holdsKey).slice(0, room);
    room -= lines.length;
    shown.push({ ...hunk, lines });
  }
  return {
    added: all.filter((line) => line.startsWith("+")).length,
    removed: all.filter((line) => line.startsWith("-")).length,
    hunks: shown,
    hiddenLines: Math.max(0, all.length - MAX_LINES),
  };
}

/** The exact change that Claude Code logged with the result of an edit, if it did. */
export function loggedDiff(result: unknown): Diff | null {
  const logged = asRecord(result);
  const hunks = asRecords(logged["structuredPatch"]).map((hunk) => ({
    oldStart: asCount(hunk["oldStart"]),
    newStart: asCount(hunk["newStart"]),
    lines: (Array.isArray(hunk["lines"]) ? hunk["lines"] : []).filter(
      (line): line is string => typeof line === "string" && /^[+ -]/.test(line),
    ),
  }));
  const holdsKey =
    asString(logged["originalFile"])?.includes(KEY_MARKER) === true;
  return toDiff(hunks, holdsKey);
}

/** The change as it was asked for, from the input of an edit. */
export function plannedDiff(input: Json): Diff | null {
  const before = asString(input["old_string"]);
  const after =
    asString(input["new_string"]) ??
    asString(input["content"]) ??
    asString(input["new_source"]);
  const old = linesOf(before ?? "");
  const now = linesOf(after ?? "");
  const shorter = Math.min(old.length, now.length);
  let start = 0;
  while (start < shorter && old[start] === now[start]) start += 1;
  let end = 0;
  while (end < shorter - start && old.at(-1 - end) === now.at(-1 - end))
    end += 1;
  // Only a whole file surely starts at line 1.
  const first = asString(input["content"]) === null ? null : 1;
  const lines = [
    ...old.slice(0, start).map((line) => ` ${line}`),
    ...old.slice(start, old.length - end).map((line) => `-${line}`),
    ...now.slice(start, now.length - end).map((line) => `+${line}`),
    ...old.slice(old.length - end).map((line) => ` ${line}`),
  ];
  return toDiff([{ oldStart: first, newStart: first, lines }]);
}
