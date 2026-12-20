/** Rows above this size are skipped, so one broken row cannot fill memory. */
export const MAX_ROW_BYTES = 64 * 1024 * 1024;

const NEWLINE = 10;

export interface Carry {
  readonly parts: readonly Uint8Array[];
  /** Bytes read since the last newline, including bytes of a row being dropped. */
  readonly size: number;
  readonly dropping: boolean;
}

export const EMPTY_CARRY: Carry = { parts: [], size: 0, dropping: false };

export interface SplitResult {
  readonly rows: readonly Uint8Array[];
  readonly dropped: number;
  readonly carry: Carry;
}

function join(parts: readonly Uint8Array[], size: number): Uint8Array {
  const [only] = parts;
  if (only && parts.length === 1) return only;
  const joined = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/** Splits a chunk into complete rows. An unfinished last row stays in `carry`. */
export function splitRows(
  carry: Carry,
  chunk: Uint8Array,
  maxRowBytes = MAX_ROW_BYTES,
): SplitResult {
  const rows: Uint8Array[] = [];
  let { size, dropping } = carry;
  let parts = [...carry.parts];
  let dropped = 0;
  let start = 0;
  for (;;) {
    const newline = chunk.indexOf(NEWLINE, start);
    const piece = chunk.subarray(
      start,
      newline === -1 ? chunk.length : newline,
    );
    size += piece.length;
    if (size > maxRowBytes) {
      dropping = true;
      parts = [];
    } else if (piece.length > 0) {
      parts.push(piece);
    }
    if (newline === -1)
      return { rows, dropped, carry: { parts, size, dropping } };
    if (dropping) dropped += 1;
    else if (size > 0) rows.push(join(parts, size));
    parts = [];
    size = 0;
    dropping = false;
    start = newline + 1;
  }
}

/** Yields every complete row. A half-written last row is left out. */
export async function* rowsIn(
  chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  let carry = EMPTY_CARRY;
  for await (const chunk of chunks) {
    const split = splitRows(carry, chunk);
    carry = split.carry;
    yield* split.rows;
  }
}
