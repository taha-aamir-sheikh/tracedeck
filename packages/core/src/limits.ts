import { usageBetween, type Usage } from "./pricing.js";
import type { Call, LimitHit } from "./summary.js";
import { FIVE_HOURS } from "./windows.js";

const SEVEN_DAYS = 7 * 86_400_000;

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
