import { localClock, nextWeek, type LocalTime } from "./clock.js";
import { usageOf, type Usage } from "./pricing.js";
import type { Call } from "./summary.js";

export interface WeeklyPace {
  readonly weeks: readonly { readonly week: string; readonly usage: Usage }[];
  readonly thisWeekUsd: number;
  /** Value per day of this week, Monday first. */
  readonly daysUsd: readonly number[];
  /** 0 is Monday. */
  readonly today: number;
  /** What an average day of earlier weeks used, or null without a full week. */
  readonly averageDayUsd: number | null;
  /** What earlier weeks had used by this same weekday and time, or null without a full week. */
  readonly averageByNowUsd: number | null;
  /** 1 is exactly average, 2 is twice as fast. */
  readonly pace: number | null;
}

const minuteOfWeek = (time: LocalTime): number =>
  (time.weekday * 24 + time.hour) * 60 + time.minute;

/** Weekly totals from Monday, and this week compared with the average of earlier weeks. */
export function weeklyPace(
  calls: readonly Call[],
  now: number,
  timeZone: string,
): WeeklyPace {
  const clock = localClock(timeZone);
  const current = clock(now);
  const timed = calls
    .filter((call) => call.at <= now)
    .sort((a, b) => a.at - b.at)
    .map((call) => ({ call, time: clock(call.at) }));
  const first = timed[0]?.time;
  const byWeek = new Map<string, typeof timed>();
  for (
    let week = first?.week ?? current.week;
    week <= current.week;
    week = nextWeek(week)
  ) {
    byWeek.set(week, []);
  }
  for (const entry of timed) byWeek.get(entry.time.week)?.push(entry);

  const thisWeek = byWeek.get(current.week) ?? [];
  const daysUsd = Array.from(
    { length: 7 },
    (_day, weekday) =>
      usageOf(
        thisWeek
          .filter(({ time }) => time.weekday === weekday)
          .map(({ call }) => call),
      ).valueUsd,
  );
  const thisWeekUsd = daysUsd.reduce((a, b) => a + b, 0);
  // Logs that begin mid-week hold only part of that week, which would lower the average.
  const partial = first && first.weekday > 0 ? first.week : null;
  const earlier = [...byWeek]
    .filter(([week]) => week !== current.week && week !== partial)
    .map(([, entries]) => entries);
  const averageUsd = (parts: readonly (typeof timed)[]): number | null =>
    parts.length > 0
      ? usageOf(parts.flat().map(({ call }) => call)).valueUsd / parts.length
      : null;
  const averageByNowUsd = averageUsd(
    earlier.map((entries) =>
      entries.filter(({ time }) => minuteOfWeek(time) <= minuteOfWeek(current)),
    ),
  );
  const averageWeekUsd = averageUsd(earlier);
  return {
    weeks: [...byWeek].map(([week, entries]) => ({
      week,
      usage: usageOf(entries.map(({ call }) => call)),
    })),
    thisWeekUsd,
    daysUsd,
    today: current.weekday,
    averageDayUsd: averageWeekUsd === null ? null : averageWeekUsd / 7,
    averageByNowUsd,
    pace: averageByNowUsd ? thisWeekUsd / averageByNowUsd : null,
  };
}
