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
/** Far more than any real count, and small enough that sums stay exact. */
const MAX_COUNT = 1e12;
export const asCount = (value: unknown): number =>
  typeof value === "number" && value > 0 && value <= MAX_COUNT ? value : 0;

/** Real rows are far flatter. Deeper ones would overflow the stack later. */
const MAX_DEPTH = 100;
export const isTooDeep = (value: unknown, depth = 0): boolean =>
  typeof value === "object" &&
  value !== null &&
  (depth > MAX_DEPTH ||
    Object.values(value).some((item) => isTooDeep(item, depth + 1)));

const EARLIEST = Date.UTC(2020, 0);
const LATEST = Date.UTC(2100, 0);

/** Rejects missing and absurd times, which would break date maths later. */
export const asTime = (ms: number): number | null =>
  ms >= EARLIEST && ms <= LATEST ? ms : null;
