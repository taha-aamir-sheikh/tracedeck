import type { DailyUse } from "./dailyData.js";
import type { Mask } from "./mask.js";
import type { Usage } from "./pricing.js";
import type { SessionData } from "./sessionsData.js";
import type { Tokens } from "./tokens.js";

/** Runs in the browser too, so nothing here may need Node. */

type Cell = string | number;
export type ExportRow = Readonly<Record<string, Cell>>;

export interface NamedSession extends SessionData {
  readonly title: string | null;
}

const AS_LOGGED: Mask = { project: (name) => name, text: (text) => text };

/** Log text can hold characters that control a terminal or reverse the text around them. */
const clean = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");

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
    id: session.id,
    title: clean(mask.text(session.title ?? "", session.project)),
    project: clean(mask.project(session.project)),
    started: session.startedAt,
    ended: session.endedAt,
    active_minutes: Math.round(session.activeMs / 60_000),
    models: clean(session.models.join(" ")),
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

/** Spreadsheets run text that starts like this as a formula. */
const FORMULA = /^\s*[=+\-@]|^[\t\r]/;

function csvCell(value: Cell): string {
  if (typeof value === "number") return String(value);
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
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
