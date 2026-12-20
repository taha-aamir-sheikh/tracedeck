import { redact } from "./redact.js";
import { withoutTags } from "./rows.js";

/** The output of a tool. A long one keeps only its first and last lines. */
export interface Excerpt {
  readonly head: string;
  readonly hiddenLines: number;
  readonly tail: string;
}

/** Real paths are shorter. Logs can hold anything. */
export const MAX_PATH = 500;
const MAX_OUTPUT = 2000;
const MAX_SIDE = 990;
const MAX_SIDE_LINES = 12;

/** Redacts before cutting, because half a secret would no longer be recognized. */
export function shorten(text: string, max: number): string {
  const safe = redact(text);
  return safe.length > max ? `${safe.slice(0, max - 3)}...` : safe;
}

export const oneLine = (text: string, max: number): string =>
  shorten(withoutTags(redact(text)).replace(/\s+/g, " ").trim(), max);

/** As many of the first lines as fit, but at least a part of one. */
function firstLines(lines: readonly string[]): string[] {
  const taken: string[] = [];
  let size = 0;
  for (const line of lines.slice(0, MAX_SIDE_LINES)) {
    if (taken.length > 0 && size + line.length >= MAX_SIDE) break;
    const isLong = line.length > MAX_SIDE;
    taken.push(isLong ? `${line.slice(0, MAX_SIDE - 3)}...` : line);
    size += line.length + 1;
  }
  return taken;
}

export function excerpt(text: string): Excerpt {
  const safe = redact(text).trimEnd();
  if (safe.length <= MAX_OUTPUT)
    return { head: safe, hiddenLines: 0, tail: "" };
  const lines = safe.split("\n");
  const head = firstLines(lines);
  const rest = lines.slice(head.length);
  const tail = firstLines(rest.slice(-MAX_SIDE_LINES).reverse()).reverse();
  return {
    head: head.join("\n"),
    hiddenLines: rest.length - tail.length,
    tail: tail.join("\n"),
  };
}
