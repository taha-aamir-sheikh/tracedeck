export type Json = Readonly<Record<string, unknown>>;

const EMPTY: Json = {};

export const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Log rows are untrusted, so every field is read through one of these. */
export const asRecord = (value: unknown): Json =>
  isRecord(value) ? value : EMPTY;
export const asRecords = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];
export const asString = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
export const asCount = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;

const EARLIEST = Date.UTC(2020, 0);
const LATEST = Date.UTC(2100, 0);

/** Rejects missing and absurd times, which would break date maths later. */
export const asTime = (ms: number): number | null =>
  ms >= EARLIEST && ms <= LATEST ? ms : null;
