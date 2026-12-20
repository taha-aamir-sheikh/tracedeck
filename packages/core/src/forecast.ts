import { learnedLimit, limitEvents } from "./limits.js";
import { usageBetween, type Usage } from "./pricing.js";
import type { Call, LimitHit } from "./summary.js";
import type { UsageWindow } from "./windows.js";

const HOUR = 3_600_000;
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

export function windowForecast(
  window: UsageWindow,
  calls: readonly Call[],
  limits: readonly LimitHit[],
  plan: string | null,
  now: number,
): WindowForecast {
  const events = limitEvents(limits, calls);
  const { usualUsd: usualLimitUsd, hits } = learnedLimit(
    events,
    "five_hour",
    plan,
    now,
  );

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
    hits,
    burnUsdPerHour,
    limitReachedAt:
      events.findLast(
        ({ type, at }) =>
          type === "five_hour" && at >= window.start && at < window.end,
      )?.at ?? null,
    projectedLimitAt:
      now + reachedIn < window.end ? Math.round(now + reachedIn) : null,
  };
}
