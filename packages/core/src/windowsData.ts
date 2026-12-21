import { usageBetween, type Usage } from "./pricing.js";
import {
  accountWindows,
  COVERAGE,
  iso,
  type ReportQuery,
} from "./reportQuery.js";
import type { UsageWindow } from "./windows.js";

export interface WindowData extends Omit<UsageWindow, "start" | "end"> {
  readonly start: string;
  readonly end: string;
  readonly usage: Usage;
  readonly limitReached: boolean;
}

export interface WindowsData {
  readonly coverage: string;
  readonly plan: string | null;
  /** Newest first. */
  readonly windows: readonly WindowData[];
}

export function windowsData(query: ReportQuery): WindowsData {
  const { selected, everything, since, plan } = query;
  const calls = selected.flatMap((session) => session.calls);
  const limits = everything.flatMap((session) => session.limits);
  const windows = accountWindows(query)
    .filter((window) => window.end > since)
    .map((window) => ({
      ...window,
      start: iso(window.start),
      end: iso(window.end),
      usage: usageBetween(calls, window.start, window.end),
      limitReached: limits.some(
        (hit) => hit.type === "five_hour" && hit.resetsAt === window.end,
      ),
    }))
    .filter((window) => window.usage.calls > 0)
    .reverse();
  return { coverage: COVERAGE, plan, windows };
}
