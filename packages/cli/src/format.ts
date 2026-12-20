import { redact } from "@tracedeck/core";

/** Removes control and invisible characters, so text from logs cannot drive the terminal. */
export const clean = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");

/** JSON that is still valid but has those same characters written as \u escapes. */
export const safeJson = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(
    /[^\P{Cc}\n]|[\p{Cf}\p{Zl}\p{Zp}]/gu,
    (character) =>
      character
        .split("")
        .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
        .join(""),
  );

const MAX_CELL = 48;

function cell(text: string): string {
  // Before cutting, because half a secret would no longer be recognized.
  const safe = clean(redact(text));
  return safe.length > MAX_CELL ? `${safe.slice(0, MAX_CELL - 3)}...` : safe;
}

/** Lines up columns: the first one to the left and the rest to the right. */
export function table(rows: readonly (readonly string[])[]): string[] {
  const cells = rows.map((row) => row.map(cell));
  const width = (column: number): number =>
    cells.reduce(
      (widest, row) => Math.max(widest, row[column]?.length ?? 0),
      0,
    );
  const widths = (cells[0] ?? []).map((_text, column) => width(column));
  return cells.map((row) => {
    const padded = row.map((text, column) =>
      column === 0
        ? text.padEnd(widths[column] ?? 0)
        : text.padStart(widths[column] ?? 0),
    );
    return `  ${padded.join("  ")}`.trimEnd();
  });
}

export const count = (value: number): string => value.toLocaleString("en-US");

export const compact = (value: number): string =>
  value.toLocaleString("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

export const usd = (value: number): string =>
  value.toLocaleString("en-US", { style: "currency", currency: "USD" });

export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Formats times as "2026-01-31 14:05" in the given time zone. */
export function timeFormat(timeZone: string): (at: string) => string {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
  });
  return (at) => format.format(new Date(at));
}
