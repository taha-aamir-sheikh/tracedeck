import type { WindowData } from "@tracedeck/core";
import { dateTime, day, usd } from "../format.js";

const TOP = 22;
const HEIGHT = 130;
const BOTTOM = TOP + HEIGHT;
const DAY = 86_400_000;

interface WindowBarsProps {
  readonly windows: readonly WindowData[];
  readonly since: string;
  readonly now: string;
  readonly usualUsd: number | null;
}

/** Midnight of every day after `from`, also on days when the clock changes. */
function midnights(from: number, to: number): number[] {
  const days: number[] = [];
  const date = new Date(from);
  date.setHours(24, 0, 0, 0);
  while (date.getTime() < to) {
    days.push(date.getTime());
    date.setDate(date.getDate() + 1);
  }
  return days;
}

const describe = ({ start, usage, limitReached }: WindowData): string =>
  `${dateTime(start)}: ${usd(usage.valueUsd)}${limitReached ? ", limit reached" : ""}`;

/** One bar per 5-hour window, placed in time. The dashed line is the usual limit. */
export function WindowBars(props: WindowBarsProps) {
  const { windows, since, now, usualUsd } = props;
  const from = Date.parse(since);
  // Room for a window that is still open.
  const to = Date.parse(windows[0]?.end ?? now);
  const length = Math.max(to, Date.parse(now)) - from;
  const x = (at: number): number =>
    Math.min(Math.max(((at - from) / length) * 100, 0), 100);
  const peak = Math.max(
    ...windows.map(({ usage }) => usage.valueUsd),
    usualUsd ?? 0,
    0.01,
  );
  const y = (value: number): number => BOTTOM - (value / peak) * HEIGHT;
  const reached = windows.filter(({ limitReached }) => limitReached);
  const usual =
    usualUsd === null ? "" : ` The usual limit is ${usd(usualUsd)}.`;
  const hits =
    reached.length === 0
      ? "None reached its limit."
      : `Reached their limit: ${reached.map(describe).join("; ")}.`;
  return (
    <svg
      className="window-bars"
      role="img"
      aria-label={`Value of ${windows.length} windows, the highest ${usd(peak)}. ${hits}${usual}`}
    >
      {midnights(from, from + length).map((at, index) => (
        <g key={at} className={index % 4 === 0 ? "day" : "day tick-inner"}>
          <line x1={`${x(at)}%`} x2={`${x(at)}%`} y1={TOP} y2={BOTTOM} />
          {/* A label near the end would be cut off. */}
          {at < from + length - DAY / 2 && (
            <text x={`${x(at)}%`} y={BOTTOM + 18} dx={2}>
              {day(at)}
            </text>
          )}
        </g>
      ))}
      {windows.map((window) => {
        const left = x(Date.parse(window.start));
        const width = x(Date.parse(window.end)) - left;
        const top = Math.min(y(window.usage.valueUsd), BOTTOM - 1);
        return (
          <g
            key={window.start}
            className={window.limitReached ? "bar reached" : "bar"}
          >
            <rect
              x={`${left + width * 0.08}%`}
              y={top}
              width={`${width * 0.84}%`}
              height={BOTTOM - top}
            />
            {window.limitReached && (
              <circle cx={`${left + width / 2}%`} cy={top - 8} r="3" />
            )}
            {/* The whole column reacts to the mouse, because low bars are hard to hit. */}
            <rect
              className="target"
              x={`${left}%`}
              y={0}
              width={`${width}%`}
              height={BOTTOM}
            >
              <title>{describe(window)}</title>
            </rect>
          </g>
        );
      })}
      <line className="base" x1="0" x2="100%" y1={BOTTOM} y2={BOTTOM} />
      {usualUsd !== null && (
        <line
          className="average"
          x1="0"
          x2="100%"
          y1={y(usualUsd)}
          y2={y(usualUsd)}
        />
      )}
    </svg>
  );
}
