import { limitEvents } from "./limits.js";
import { usageBetween, type Usage } from "./pricing.js";
import type { Call, LimitHit } from "./summary.js";
import type { UsageWindow } from "./windows.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Limits change over time, so only the latest hits count. */
const LATEST_HITS = 10;
/** A shorter measurement would turn one reply into an absurd hourly rate. */
const MIN_BURN_MS = HOUR / 6;

export interface WindowForecast {
  /** Usage of the whole account in this window, whatever project is chosen. */
  readonly usage: Usage;
  /** Median value used when earlier windows hit their limit, or null without any hit. */
  readonly usualLimitUsd: number | null;
  readonly hits: number;
  /** Value per hour over the last hour. */
  readonly burnUsdPerHour: number;
  readonly limitReachedAt: number | null;
  /** When the usual limit would be reached at this rate, or null if not before the reset. */
  readonly projectedLimitAt: number | null;
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const low = sorted[Math.ceil(middle) - 1];
  const high = sorted[Math.floor(middle)];
  return low === undefined || high === undefined ? null : (low + high) / 2;
}

export function windowForecast(
  window: UsageWindow,
  calls: readonly Call[],
  limits: readonly LimitHit[],
  plan: string,
  now: number,
): WindowForecast {
  // Ultra and API use normally have no 5-hour limit, so old hits may come from another plan.
  const since = plan === "ultra" || plan === "api" ? now - 30 * DAY : 0;
  const events = limitEvents(limits, calls).filter(
    ({ type, at }) => type === "five_hour" && at >= since,
  );
  const values = events
    .flatMap(({ usage }) =>
      usage && usage.valueUsd > 0 ? [usage.valueUsd] : [],
    )
    .slice(-LATEST_HITS);
  const usualLimitUsd = median(values);

  const usage = usageBetween(calls, window.start, window.end);
  const burnStart = Math.max(window.start, now - HOUR);
  const burnMs = Math.max(now - burnStart, MIN_BURN_MS);
  const burnUsdPerHour =
    (usageBetween(calls, burnStart, now + 1).valueUsd / burnMs) * HOUR;
  const left =
    usualLimitUsd === null ? 0 : Math.max(0, usualLimitUsd - usage.valueUsd);
  const reachedIn = left > 0 ? (left / burnUsdPerHour) * HOUR : Infinity;
  return {
    usage,
    usualLimitUsd,
    hits: values.length,
    burnUsdPerHour,
    limitReachedAt:
      events.findLast(({ at }) => at >= window.start && at < window.end)?.at ??
      null,
    projectedLimitAt:
      now + reachedIn < window.end ? Math.round(now + reachedIn) : null,
  };
}
