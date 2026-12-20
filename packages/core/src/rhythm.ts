import { localClock } from "./clock.js";
import type { Prompt } from "./summary.js";

/** Prompt counts as 7 weekdays (Monday first) of 24 hours. */
export function promptsByHour(
  prompts: readonly Prompt[],
  timeZone: string,
): number[][] {
  const clock = localClock(timeZone);
  const times = prompts.map((prompt) => clock(prompt.at));
  return Array.from({ length: 7 }, (_day, weekday) =>
    Array.from(
      { length: 24 },
      (_hour, hour) =>
        times.filter((time) => time.weekday === weekday && time.hour === hour)
          .length,
    ),
  );
}
