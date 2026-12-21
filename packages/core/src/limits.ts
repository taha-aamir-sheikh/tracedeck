import { usageBetween, type Usage } from "./pricing.js";
import type { Call, LimitHit } from "./summary.js";
import { FIVE_HOURS } from "./windows.js";

const DAY = 86_400_000;
const SEVEN_DAYS = 7 * DAY;
/** Limits change over time, so only the latest hits count. */
const LATEST_HITS = 10;

export interface LimitEvent extends LimitHit {
  /** Usage in the limited period up to this moment, or null if the period is unknown. */
  readonly usage: Usage | null;
}

function periodOf(type: string): number | null {
  if (type === "five_hour") return FIVE_HOURS;
  return type.startsWith("seven_day") ? SEVEN_DAYS : null;
}

/** One event per limit reached. Retries against the same limit are logged again and dropped. */
export function limitEvents(
  limits: readonly LimitHit[],
  calls: readonly Call[],
): LimitEvent[] {
  const first = new Map<string, LimitHit>();
  for (const hit of [...limits].sort((a, b) => a.at - b.at)) {
    const key = `${hit.type}:${String(hit.resetsAt ?? hit.at)}`;
    if (!first.has(key)) first.set(key, hit);
  }
  return [...first.values()].map((hit) => {
    const period = periodOf(hit.type);
    const known = period !== null && hit.resetsAt !== null;
    return {
      ...hit,
      usage: known ? usageBetween(calls, hit.resetsAt - period, hit.at) : null,
    };
  });
}

/** What was used when a limit was hit. Anthropic does not publish limits as numbers. */
export interface LearnedLimit {
  /** The median, or null without any hit. */
  readonly usualUsd: number | null;
  readonly lowUsd: number | null;
  readonly highUsd: number | null;
  readonly hits: number;
}

function median(sorted: readonly number[]): number | null {
  const middle = sorted.length / 2;
  const low = sorted[Math.ceil(middle) - 1];
  const high = sorted[Math.floor(middle)];
  return low === undefined || high === undefined ? null : (low + high) / 2;
}

export function learnedLimit(
  events: readonly LimitEvent[],
  type: "five_hour" | "seven_day",
  plan: string | null,
  now: number,
): LearnedLimit {
  // Ultra and API use normally have no 5-hour limit, so old hits may come from another plan.
  const since = plan === "ultra" || plan === "api" ? now - 30 * DAY : 0;
  const values = events
    .filter((event) => event.type === type && event.at >= since)
    .flatMap(({ usage }) =>
      usage && usage.valueUsd > 0 ? [usage.valueUsd] : [],
    )
    .slice(-LATEST_HITS)
    .sort((a, b) => a - b);
  return {
    usualUsd: median(values),
    lowUsd: values[0] ?? null,
    highUsd: values.at(-1) ?? null,
    hits: values.length,
  };
}
