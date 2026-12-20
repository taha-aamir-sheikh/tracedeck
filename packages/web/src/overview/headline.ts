import type { SummaryData } from "@tracedeck/core";
import { clock, duration } from "../format.js";

const HOUR = 3_600_000;

type OpenWindow = NonNullable<SummaryData["fiveHourWindow"]>;

/** One sentence that says whether the 5-hour limit is a problem right now. */
export function headline(
  { end, forecast }: OpenWindow,
  plan: string | null,
): string {
  const { limitReachedAt, projectedLimitAt, usualLimitUsd, usage } = forecast;
  if (limitReachedAt !== null)
    return `Limit reached at ${clock(limitReachedAt)}, resets at ${clock(end)}`;
  if (usualLimitUsd === null) {
    if (plan === "api") return "Pay per use has no 5-hour limit";
    if (plan === "ultra") return "No 5-hour limit seen on your Ultra plan";
    return "No limit hit yet, so there is nothing to compare with";
  }
  if (usage.valueUsd >= usualLimitUsd)
    return "Past your usual limit, but no limit hit yet";
  if (projectedLimitAt === null) return "Comfortably within your usual limit";
  const early = Date.parse(end) - Date.parse(projectedLimitAt);
  return `On pace to hit your limit at ${clock(projectedLimitAt)}, ${early < HOUR ? `${Math.round(early / 60_000)} min` : duration(early)} before reset`;
}
