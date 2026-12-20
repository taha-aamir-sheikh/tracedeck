/** Rows that begin steps of the replay, as [time, row, number of steps]. */
export type StepRow = readonly [at: number, row: string, steps: number];
/** One step: the row that begins it, and its place among the steps of that row. */
export type StepRef = readonly [row: string, place: number];

interface HasSteps {
  readonly steps: readonly StepRow[];
}

/** The random end of a row id. Whole ids would double the size of the cache. */
export const rowKey = (id: string): string => id.slice(-12);

/** The step rows of a session in the order of its replay. Rows copied between files count once. */
function inOrder(files: readonly HasSteps[]): StepRow[] {
  const rows = new Map<string, StepRow>();
  for (const { steps } of files)
    for (const row of steps) if (!rows.has(row[1])) rows.set(row[1], row);
  return [...rows.values()].sort((a, b) => a[0] - b[0]);
}

/** Finds the number of a step in the replay, counting from 1, without reading the logs. */
export function stepNumbers(
  files: readonly HasSteps[],
): (step: StepRef) => number {
  const before = new Map<string, number>();
  let total = 0;
  for (const [, row, steps] of inOrder(files)) {
    before.set(row, total);
    total += steps;
  }
  return ([row, place]) => (before.get(row) ?? 0) + place + 1;
}

export interface StepsStart {
  /** The time of the last of the first steps, or null if those are all steps. */
  readonly until: number | null;
  readonly total: number;
}

/** Tells how far to read the logs for the first `count` steps. */
export function stepsStart(
  files: readonly HasSteps[],
  count: number,
): StepsStart {
  let total = 0;
  let until: number | null = null;
  for (const [at, , steps] of inOrder(files)) {
    total += steps;
    if (until === null && total >= count) until = at;
  }
  return { until: total > count ? until : null, total };
}
