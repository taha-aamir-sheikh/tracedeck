import { usd } from "../format.js";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TOP = 20;
const HEIGHT = 110;
const SLOT = 100 / DAYS.length;

interface WeekBarsProps {
  readonly values: readonly number[];
  readonly today: number;
  readonly average: number | null;
}

/** Value per day, with a dashed line for a usual day. */
export function WeekBars({ values, today, average }: WeekBarsProps) {
  const peak = Math.max(...values, average ?? 0, 0.01);
  const heightOf = (value: number): number => (value / peak) * HEIGHT;
  const days = values
    .slice(0, today + 1)
    .map((value, day) => `${DAYS[day] ?? ""} ${usd(value)}`);
  const usual = average === null ? "" : `. A usual day is ${usd(average)}`;
  const averageY = TOP + HEIGHT - heightOf(average ?? 0);
  return (
    <svg
      className="week-bars"
      role="img"
      aria-label={`Value per day: ${days.join(", ")}${usual}.`}
    >
      {values.map((value, day) => {
        const center = `${(day + 0.5) * SLOT}%`;
        const top = TOP + HEIGHT - heightOf(value);
        return (
          <g key={DAYS[day]} className={day === today ? "bar today" : "bar"}>
            <rect
              x={`${(day + 0.2) * SLOT}%`}
              y={top}
              width={`${SLOT * 0.6}%`}
              height={heightOf(value)}
            />
            {day <= today && (
              <text
                className="value"
                x={center}
                y={top - 6}
                textAnchor="middle"
              >
                ${Math.round(value)}
              </text>
            )}
            <text x={center} y={TOP + HEIGHT + 18} textAnchor="middle">
              {DAYS[day]}
            </text>
          </g>
        );
      })}
      <line
        className="base"
        x1="0"
        x2="100%"
        y1={TOP + HEIGHT}
        y2={TOP + HEIGHT}
      />
      {average !== null && (
        <line
          className="average"
          x1="0"
          x2="100%"
          y1={averageY}
          y2={averageY}
        />
      )}
    </svg>
  );
}
