import type { Call, LimitHit } from "./summary.js";

export const FIVE_HOURS = 5 * 3_600_000;
const TEN_MINUTES = 600_000;

export interface UsageWindow {
  readonly start: number;
  readonly end: number;
  /** "logged" windows come from a logged reset time, "estimated" ones from the first reply. */
  readonly source: "logged" | "estimated";
}

/**
 * Finds the 5-hour windows. Logged reset times are exact. Other windows are assumed to
 * start at the first reply, rounded down to 10 minutes, which matches the logged ones.
 */
export function fiveHourWindows(
  calls: readonly Pick<Call, "at">[],
  limits: readonly LimitHit[],
): UsageWindow[] {
  const ends = limits.flatMap((hit) =>
    hit.type === "five_hour" && hit.resetsAt !== null ? [hit.resetsAt] : [],
  );
  const logged = [...new Set(ends)]
    .sort((a, b) => a - b)
    .map((end): UsageWindow => ({
      start: end - FIVE_HOURS,
      end,
      source: "logged",
    }));
  const estimated: UsageWindow[] = [];
  for (const at of calls.map((call) => call.at).sort((a, b) => a - b)) {
    if (at < (estimated.at(-1)?.end ?? 0)) continue;
    if (logged.some((window) => at >= window.start && at < window.end))
      continue;
    const previousEnd = Math.max(
      logged.findLast((window) => window.end <= at)?.end ?? 0,
      estimated.at(-1)?.end ?? 0,
    );
    const nextStart =
      logged.find((window) => window.start > at)?.start ?? Infinity;
    const start = Math.max(
      Math.floor(at / TEN_MINUTES) * TEN_MINUTES,
      previousEnd,
    );
    estimated.push({
      start,
      end: Math.min(start + FIVE_HOURS, nextStart),
      source: "estimated",
    });
  }
  return [...logged, ...estimated].sort((a, b) => a.start - b.start);
}
