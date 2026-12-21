export type Span = readonly [start: number, end: number];

/** A pause longer than this counts as idle time. */
export const IDLE_MS = 5 * 60_000;

export function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start - last[1] <= IDLE_MS) {
      merged[merged.length - 1] = [last[0], Math.max(last[1], end)];
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export const spanTotal = (spans: readonly Span[]): number =>
  spans.reduce((total, [start, end]) => total + end - start, 0);

/** Active time up to a moment, so a replay's clock leaves out the same breaks as its total. */
export const activeUntil = (spans: readonly Span[], at: number): number =>
  spanTotal(
    spans.flatMap(([start, end]): Span[] =>
      start < at ? [[start, Math.min(end, at)]] : [],
    ),
  );
