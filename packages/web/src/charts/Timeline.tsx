import { clock } from "../format.js";

const HOUR = 3_600_000;
const BAR_Y = 36;
const BAR_HEIGHT = 8;
const LABEL_Y = 64;

interface TimelineProps {
  readonly start: string;
  readonly end: string;
  readonly now: string;
  /** When the usual limit would be reached, if that is before the reset. */
  readonly limitAt: string | null;
  readonly label: string;
}

const anchorAt = (position: number): "start" | "middle" | "end" => {
  if (position < 12) return "start";
  return position > 88 ? "end" : "middle";
};

/** The current window from its start to its reset. */
export function Timeline(props: TimelineProps) {
  const { start, end, now, limitAt, label } = props;
  const from = Date.parse(start);
  const length = Date.parse(end) - from;
  const position = (at: number): number =>
    Math.min(Math.max(((at - from) / length) * 100, 0), 100);
  const nowX = position(Date.parse(now));
  const limitX = limitAt === null ? null : position(Date.parse(limitAt));
  const hours = Array.from(
    { length: Math.floor(length / HOUR) + 1 },
    (_hour, index) => from + index * HOUR,
  );
  const middle = BAR_Y + BAR_HEIGHT / 2;
  return (
    <svg className="timeline" role="img" aria-label={label}>
      <rect
        className="track"
        y={BAR_Y}
        width="100%"
        height={BAR_HEIGHT}
        rx="2"
      />
      {hours.map((at, index) => (
        <text
          key={at}
          x={`${position(at)}%`}
          y={LABEL_Y}
          textAnchor={anchorAt(position(at))}
          className={index % 5 === 0 ? "tick" : "tick tick-inner"}
        >
          {clock(new Date(at).toISOString())}
        </text>
      ))}
      <rect
        className="used"
        y={BAR_Y}
        width={`${nowX}%`}
        height={BAR_HEIGHT}
        rx="2"
      />
      <line
        className="projection"
        x1={`${nowX}%`}
        x2={`${limitX ?? 100}%`}
        y1={middle}
        y2={middle}
      />
      {limitAt !== null && limitX !== null && (
        <g className="limit">
          <line
            x1={`${limitX}%`}
            x2={`${limitX}%`}
            y1={15}
            y2={BAR_Y + BAR_HEIGHT + 4}
          />
          <text x={`${limitX}%`} y={10} textAnchor={anchorAt(limitX)}>
            usual limit ≈ {clock(limitAt)}
          </text>
        </g>
      )}
      <g className="now">
        <line
          x1={`${nowX}%`}
          x2={`${nowX}%`}
          y1={BAR_Y - 16}
          y2={BAR_Y + BAR_HEIGHT + 4}
        />
        {/* On the left, where the limit marker can never be, unless there is no room. */}
        <text
          x={`${nowX}%`}
          y={BAR_Y - 8}
          dx={nowX < 12 ? 6 : -6}
          textAnchor={nowX < 12 ? "start" : "end"}
        >
          now
        </text>
      </g>
    </svg>
  );
}
