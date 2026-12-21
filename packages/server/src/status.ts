import { join } from "node:path";

/** What the status line needs, in a file small enough to read in a moment. */
export interface SavedStatus {
  readonly savedAt: number;
  /** When the open 5-hour window resets, in milliseconds. Only if its limit is known. */
  readonly windowEnd?: number;
  /** Share of the usual limit used in the open window. */
  readonly windowShare?: number;
  /** Active time of each session of the last day, by session id. */
  readonly activeMs: Readonly<Record<string, number>>;
}

export const statusPath = (home: string): string =>
  join(home, ".tracedeck", "status.json");
