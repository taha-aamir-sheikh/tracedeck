export interface LocalTime {
  /** 0 is Monday. */
  readonly weekday: number;
  readonly hour: number;
  readonly minute: number;
  /** This day, as YYYY-MM-DD. */
  readonly date: string;
  /** The Monday that starts this week, as YYYY-MM-DD. */
  readonly week: string;
}

const DAY = 86_400_000;

const isoDate = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** Returns a reader of wall-clock time in one time zone, so results don't depend on the machine. */
export function localClock(timeZone: string): (at: number) => LocalTime {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  });
  return (at) => {
    const parts = new Map(
      format.formatToParts(at).map((part) => [part.type, Number(part.value)]),
    );
    const part = (type: Intl.DateTimeFormatPartTypes): number =>
      parts.get(type) ?? 0;
    const day = Date.UTC(part("year"), part("month") - 1, part("day"));
    const weekday = (new Date(day).getUTCDay() + 6) % 7;
    return {
      weekday,
      hour: part("hour"),
      minute: part("minute"),
      date: isoDate(day),
      week: isoDate(day - weekday * DAY),
    };
  };
}

/** Midnight that began this day. Steps back once more on days when the clock changed. */
export function startOfDay(at: number, timeZone: string): number {
  const clock = localClock(timeZone);
  const minute = Math.floor(at / 60_000) * 60_000;
  const { hour, minute: past } = clock(minute);
  const guess = minute - (hour * 60 + past) * 60_000;
  const found = clock(guess);
  if (found.hour === 0) return guess - found.minute * 60_000;
  return found.hour < 12
    ? guess - (found.hour * 60 + found.minute) * 60_000
    : guess + ((24 - found.hour) * 60 - found.minute) * 60_000;
}

export const nextWeek = (week: string): string =>
  isoDate(Date.parse(week) + 7 * DAY);
