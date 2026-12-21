import { learnedLimit, limitEvents, type LearnedLimit } from "./limits.js";
import { usageBetween } from "./pricing.js";
import {
  accountWindows,
  COVERAGE,
  iso,
  type ReportQuery,
} from "./reportQuery.js";
import { weeklyPace } from "./weekly.js";
import { windowsData, type WindowData } from "./windowsData.js";

/** Limits belong to the whole account, so a chosen project changes nothing here. */
export interface PlanLimits {
  readonly coverage: string;
  readonly plan: string | null;
  readonly now: string;
  readonly since: string;
  readonly fiveHour: LearnedLimit;
  readonly weekly: LearnedLimit;
  readonly openWindow: {
    readonly end: string;
    readonly usedUsd: number;
  } | null;
  readonly week: {
    /** The Monday that starts this week. */
    readonly start: string | null;
    readonly usedUsd: number;
    readonly averageDayUsd: number | null;
    readonly pace: number | null;
  };
  /** Newest first. */
  readonly windows: readonly WindowData[];
}

export function planLimits(query: ReportQuery): PlanLimits {
  const { everything, plan, now, since, timeZone } = query;
  const calls = everything.flatMap((session) => session.calls);
  const events = limitEvents(
    everything.flatMap((session) => session.limits),
    calls,
  );
  const open = accountWindows(query).find(
    ({ start, end }) => start <= now && now < end,
  );
  const week = weeklyPace(calls, now, timeZone);
  return {
    coverage: COVERAGE,
    plan,
    now: iso(now),
    since: iso(since),
    fiveHour: learnedLimit(events, "five_hour", plan, now),
    weekly: learnedLimit(events, "seven_day", plan, now),
    openWindow: open
      ? {
          end: iso(open.end),
          usedUsd: usageBetween(calls, open.start, open.end).valueUsd,
        }
      : null,
    week: {
      start: week.weeks.at(-1)?.week ?? null,
      usedUsd: week.thisWeekUsd,
      averageDayUsd: week.averageDayUsd,
      pace: week.pace,
    },
    windows: windowsData({ ...query, selected: everything }).windows,
  };
}
