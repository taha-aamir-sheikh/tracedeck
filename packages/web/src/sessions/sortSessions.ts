import type { SessionRow } from "@tracedeck/server";

interface Column {
  readonly name: string;
  readonly sortBy: (session: SessionRow) => string | number;
  readonly number?: boolean;
}

export const COLUMNS: readonly Column[] = [
  { name: "Title", sortBy: ({ title }) => (title ?? "").toLowerCase() },
  { name: "Project", sortBy: ({ project }) => project.toLowerCase() },
  { name: "Started", sortBy: ({ startedAt }) => startedAt, number: true },
  { name: "Duration", sortBy: ({ activeMs }) => activeMs, number: true },
  { name: "Prompts", sortBy: ({ prompts }) => prompts.length, number: true },
  { name: "Errors", sortBy: ({ errors }) => errors.length, number: true },
  { name: "Value", sortBy: ({ valueUsd }) => valueUsd, number: true },
  { name: "Status", sortBy: ({ running }) => (running ? 0 : 1) },
];

export interface Sort {
  readonly column: string;
  readonly descending: boolean;
}

const columnNamed = (wanted: string): Column | undefined =>
  COLUMNS.find(({ name }) => name === wanted);

export const isNumberColumn = (name: string): boolean =>
  columnNamed(name)?.number === true;

export function sortSessions(
  sessions: readonly SessionRow[],
  { column, descending }: Sort,
): SessionRow[] {
  const sortBy = columnNamed(column)?.sortBy;
  if (!sortBy) return [...sessions];
  const direction = descending ? -1 : 1;
  return [...sessions].sort((a, b) => {
    const [x, y] = [sortBy(a), sortBy(b)];
    if (x === y) return 0;
    return x < y ? -direction : direction;
  });
}
