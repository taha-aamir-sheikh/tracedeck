import type { ReplayStep } from "@tracedeck/core";
import type { Span } from "@tracedeck/core/spans";
import { memo, useRef, useState } from "react";
import { compact, count } from "../format.js";
import { useNames, type Names } from "../names.js";
import { clockOf, newTokens, offset } from "./steps.js";

const MAX_COLUMNS = 240;
/** Half the widest tooltip, so it stays inside the window. */
const TIP_ROOM = 160;
const HEIGHT = 48;
/** Room above the bars for the marks of edits and errors. */
const MARKS = 10;

interface StepsProps {
  readonly steps: readonly ReplayStep[];
}

const columnsFor = (steps: readonly ReplayStep[]): number =>
  Math.min(steps.length, MAX_COLUMNS);

/** Token bars and marks. One shape per kind, because thousands of elements would be slow. */
const Shapes = memo(function Shapes({ steps }: StepsProps) {
  const columns = columnsFor(steps);
  const tokens = Array.from({ length: columns }, () => 0);
  const edits = new Set<number>();
  const errors = new Set<number>();
  for (const [index, step] of steps.entries()) {
    const column = Math.floor((index / steps.length) * columns);
    tokens[column] = (tokens[column] ?? 0) + newTokens(step);
    if (step.kind === "edit") edits.add(column);
    if (step.kind === "error") errors.add(column);
  }
  const peak = tokens.reduce((most, one) => Math.max(most, one), 1);
  const bar = (value: number, x: number): string => {
    const top = HEIGHT - ((HEIGHT - MARKS) * value) / peak;
    return `M${x + 0.1} ${HEIGHT}V${top.toFixed(2)}h.8V${HEIGHT}z`;
  };
  const marks = (found: ReadonlySet<number>): string =>
    [...found].map((x) => `M${x + 0.5} 0v${MARKS - 3}`).join("");
  return (
    <>
      <path className="token-bars" d={tokens.map(bar).join("")} />
      <path
        className="edit-marks"
        d={marks(edits)}
        vectorEffect="non-scaling-stroke"
      />
      <path
        className="error-marks"
        d={marks(errors)}
        vectorEffect="non-scaling-stroke"
      />
    </>
  );
});

const SHORT_TITLE = 60;

/** What the tooltip says about a step: number, time, kind, title and tokens. */
export function stepTip(
  steps: readonly ReplayStep[],
  number: number,
  spans: readonly Span[],
  names: Pick<Names, "text">,
  project: string,
): string {
  const step = steps[number - 1];
  if (!step) return "";
  const title = names.text(step.file ?? step.title, project);
  const short =
    title.length > SHORT_TITLE ? `${title.slice(0, SHORT_TITLE - 1)}…` : title;
  const tokens = newTokens(step);
  return [
    `Step ${count(number)}`,
    offset(step.at, spans),
    step.kind,
    short,
    tokens > 0 ? `${compact(tokens)} tokens` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

interface ScrubberProps extends StepsProps {
  readonly spans: readonly Span[];
  readonly project: string;
  /** The whole session, which may go on after its last step. */
  readonly activeMs: number;
  readonly selected: number;
  readonly select: (number: number) => void;
}

export function Scrubber(props: ScrubberProps) {
  const { steps, spans, project, activeMs, selected, select } = props;
  const names = useNames();
  const track = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const columns = columnsFor(steps);
  const x = ((selected - 0.5) / steps.length) * columns;
  const last = steps.at(-1)?.at ?? "";
  const at = offset(steps[selected - 1]?.at ?? last, spans);
  // The mouse wins over the keys, as it moves on purpose.
  const shown = hovered ?? (focused ? selected : null);
  const box = shown === null ? null : track.current?.getBoundingClientRect();
  return (
    <div className="scrubber">
      <div
        ref={track}
        className="scrubber-track"
        onMouseMove={({ clientX, currentTarget }) => {
          const { left, width } = currentTarget.getBoundingClientRect();
          const share = (clientX - left) / width;
          setHovered(
            Math.min(
              steps.length,
              Math.max(1, Math.ceil(share * steps.length)),
            ),
          );
        }}
        onMouseLeave={() => {
          setHovered(null);
        }}
        onFocus={() => {
          setFocused(true);
        }}
        onBlur={() => {
          setFocused(false);
        }}
      >
        {shown !== null && box && (
          <span
            className="tip-text scrubber-tip"
            role="tooltip"
            style={{
              left: Math.min(
                box.left + ((shown - 0.5) / steps.length) * box.width,
                innerWidth - TIP_ROOM,
              ),
              top: box.top - 8,
            }}
          >
            {stepTip(steps, shown, spans, names, project)}
          </span>
        )}
        <svg
          viewBox={`0 0 ${columns} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <Shapes steps={steps} />
          <line
            className="position"
            x1={x}
            x2={x}
            y2={HEIGHT}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <input
          type="range"
          aria-label="Position in the session"
          aria-valuetext={`Step ${selected} of ${steps.length}, ${steps[selected - 1]?.kind ?? ""} at ${at}`}
          min={1}
          max={steps.length}
          value={selected}
          onChange={(event) => {
            select(Number(event.target.value));
          }}
        />
      </div>
      <div className="scrubber-legend">
        <span>{at}</span>
        <span className="token-key">new tokens per step</span>
        <span className="edit-key">edit</span>
        <span className="error-key">error</span>
        <span className="scrubber-end">
          {count(steps.length)} steps · {clockOf(activeMs)} active
        </span>
      </div>
    </div>
  );
}
