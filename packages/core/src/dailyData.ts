import { localClock } from "./clock.js";
import { usageOf, type Usage } from "./pricing.js";
import type { ReportQuery } from "./reportQuery.js";

export interface DailyUse {
  /** As YYYY-MM-DD in the chosen time zone. */
  readonly date: string;
  readonly sessions: number;
  readonly prompts: number;
  readonly usage: Usage;
}

/** Usage per day, oldest first. Days without any use are left out. */
export function dailyData({ recent, timeZone }: ReportQuery): DailyUse[] {
  const clock = localClock(timeZone);
  const byDay = <T extends { readonly at: number }>(
    items: readonly T[],
  ): Map<string, T[]> => {
    const days = new Map<string, T[]>();
    for (const item of items) {
      const { date } = clock(item.at);
      const day = days.get(date);
      if (day) day.push(item);
      else days.set(date, [item]);
    }
    return days;
  };
  const calls = byDay(
    recent.flatMap((session) =>
      session.calls.map((call) => ({ ...call, session: session.id })),
    ),
  );
  const prompts = byDay(
    recent.flatMap((session) =>
      session.prompts.map(({ at }) => ({ at, session: session.id })),
    ),
  );
  return [...new Set([...calls.keys(), ...prompts.keys()])]
    .sort()
    .map((date) => {
      const ownCalls = calls.get(date) ?? [];
      const ownPrompts = prompts.get(date) ?? [];
      return {
        date,
        sessions: new Set(
          [...ownCalls, ...ownPrompts].map(({ session }) => session),
        ).size,
        prompts: ownPrompts.length,
        usage: usageOf(ownCalls),
      };
    });
}
