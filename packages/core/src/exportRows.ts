import type { DailyUse } from "./dailyData.js";
import type { Mask } from "./mask.js";
import type { Usage } from "./pricing.js";
import type { SessionData } from "./sessionsData.js";
import type { Tokens } from "./tokens.js";
import { plainLine } from "./unicode.js";

/** Runs in the browser too, so nothing here may need Node. */

type Cell = string | number;
export type ExportRow = Readonly<Record<string, Cell>>;

export interface NamedSession extends SessionData {
  readonly title: string | null;
}

const AS_LOGGED: Mask = { project: (name) => name, text: (text) => text };

const dollars = (value: number): number => Math.round(value * 10_000) / 10_000;

const tokenCells = (tokens: Tokens): ExportRow => ({
  input_tokens: tokens.input,
  output_tokens: tokens.output,
  cache_write_tokens: tokens.cacheWrite,
  cache_read_tokens: tokens.cacheRead,
});

/** One row per session, with names masked if a mask is given. */
export const sessionRows = (
  sessions: readonly NamedSession[],
  mask: Mask = AS_LOGGED,
): ExportRow[] =>
  sessions.map((session) => ({
    id: plainLine(session.id),
    title: plainLine(mask.text(session.title ?? "", session.project)),
    project: plainLine(mask.project(session.project)),
    started: session.startedAt,
    ended: session.endedAt,
    active_minutes: Math.round(session.activeMs / 60_000),
    models: plainLine(session.models.join(" ")),
    prompts: session.prompts.length,
    tool_calls: session.toolCalls,
    files_changed: session.filesTouched.length,
    errors: session.errors.length,
    ...tokenCells(session.tokens),
    value_usd: dollars(session.valueUsd),
  }));

const usageCells = ({ calls, tokens, valueUsd }: Usage): ExportRow => ({
  replies: calls,
  ...tokenCells(tokens),
  value_usd: dollars(valueUsd),
});

export const dailyRows = (days: readonly DailyUse[]): ExportRow[] =>
  days.map(({ date, sessions, prompts, usage }) => ({
    date,
    sessions,
    prompts,
    ...usageCells(usage),
  }));

/**
 * Spreadsheets run text that starts like this as a formula. In many countries they also
 * split a line at each semicolon, so a formula can begin in the middle of a cell.
 */
const FORMULA = /(^|[;\t])(\s*)(?=[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/g;

function csvCell(value: Cell): string {
  if (typeof value === "number") return String(value);
  const safe = value
    .replace(FORMULA, (_match, before: string, spaces: string) =>
      before === "" ? `'${spaces}` : `${before}${spaces}'`,
    )
    .replace(/^(?=[\t\r])/, "'");
  return /[",;\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows: readonly ExportRow[]): string {
  const names = Object.keys(rows[0] ?? {});
  return [
    names.map(csvCell),
    ...rows.map((row) => names.map((name) => csvCell(row[name] ?? ""))),
  ]
    .map((cells) => `${cells.join(",")}\r\n`)
    .join("");
}

export const toJson = (rows: readonly ExportRow[]): string =>
  `${JSON.stringify(rows, null, 2)}\n`;
