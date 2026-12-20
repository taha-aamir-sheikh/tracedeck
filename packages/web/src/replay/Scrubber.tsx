import type { ReplayStep } from "@tracedeck/core";
import { memo } from "react";
import { count } from "../format.js";
import { newTokens, offset } from "./steps.js";

const MAX_COLUMNS = 240;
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

interface ScrubberProps extends StepsProps {
  readonly start: string;
  readonly selected: number;
  readonly select: (number: number) => void;
}

export function Scrubber({ steps, start, selected, select }: ScrubberProps) {
  const columns = columnsFor(steps);
  const x = ((selected - 0.5) / steps.length) * columns;
  const at = offset(steps[selected - 1]?.at ?? start, start);
  return (
    <div className="scrubber">
      <div className="scrubber-track">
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
          aria-valuetext={`Step ${selected} of ${steps.length}, at ${at}`}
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
          {count(steps.length)} steps ·{" "}
          {offset(steps.at(-1)?.at ?? start, start)}
        </span>
      </div>
    </div>
  );
}
