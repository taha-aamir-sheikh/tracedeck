import { join } from "node:path";

/** What the status line needs, in a file small enough to read in a moment. */
export interface SavedStatus {
  readonly savedAt: number;
  /** When the open 5-hour window resets, in milliseconds. */
  readonly windowEnd: number;
  /** Share of the usual limit used in the open window. */
  readonly windowShare: number;
}

export const statusPath = (home: string): string =>
  join(home, ".tracedeck", "status.json");
