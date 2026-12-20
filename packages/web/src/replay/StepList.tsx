import type { SessionReplay } from "@tracedeck/server";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { compact } from "../format.js";
import { LogText, PlaceName, useNames } from "../names.js";
import { Empty, useTip } from "../ui.js";
import { fileName, newTokens, offset, type TimelineRow } from "./steps.js";

/** Must match the height of `.step` in the styles. */
const ROW_HEIGHT = 32;
/** Rows drawn above and below the visible ones, so quick scrolling shows no gaps. */
const EXTRA_ROWS = 10;
const FIRST_HEIGHT = 600;

interface StepRowProps {
  readonly row: TimelineRow;
  readonly replay: SessionReplay;
  readonly selected: boolean;
  readonly select: (number: number) => void;
}

function StepRow({ row, replay, selected, select }: StepRowProps) {
  const names = useNames();
  const { steps, spans, project } = replay;
  const step = steps[row.first - 1];
  const full =
    step?.file == null
      ? names.text(step?.title ?? "", project)
      : fileName(step.file, replay, names);
  const { handlers, tip } = useTip(full, true);
  if (!step) return null;
  const reads = steps.slice(row.first - 1, row.last);
  const tokens = reads.reduce((sum, read) => sum + newTokens(read), 0);
  const onlyFiles = reads.every(({ file }) => file !== null);
  const button = (
    <button
      type="button"
      className="step"
      aria-current={selected ? "step" : undefined}
      onClick={() => {
        select(row.first);
      }}
      {...handlers}
    >
      <span className="step-time">{offset(step.at, spans)}</span>
      <span className={`tag ${step.kind}`}>{step.kind}</span>
      <span className="step-title cut">
        {reads.length > 1 ? (
          `${reads.length} ${onlyFiles ? "files" : "files and searches"}`
        ) : step.file === null ? (
          <LogText text={step.title} project={project} />
        ) : (
          <PlaceName name={fileName(step.file, replay, names)} />
        )}
      </span>
      <span className="step-tokens">{tokens > 0 && compact(tokens)}</span>
    </button>
  );
  return (
    <>
      {button}
      {reads.length === 1 && tip}
    </>
  );
}

interface StepListProps {
  readonly rows: readonly TimelineRow[];
  readonly replay: SessionReplay;
  readonly selected: number;
  readonly select: (number: number) => void;
  /** Shown right below the selected step, on small screens only. */
  readonly inspector: ReactNode;
}

/** The timeline. Only the rows on screen are in the page, so long sessions stay fast. */
export function StepList(props: StepListProps) {
  const { rows, replay, selected, select, inspector } = props;
  const box = useRef<HTMLDivElement>(null);
  const opened = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(FIRST_HEIGHT);
  const [openedHeight, setOpenedHeight] = useState(0);
  const [top, setTop] = useState(0);
  const current = rows.findIndex(
    ({ first, last }) => first <= selected && selected <= last,
  );
  const hasInspector = inspector !== null && current >= 0;
  const extra = hasInspector ? openedHeight : 0;

  // Rows below the opened inspector start further down.
  const firstVisible =
    current >= 0 && top > (current + 1) * ROW_HEIGHT
      ? Math.max(current, Math.floor((top - extra) / ROW_HEIGHT))
      : Math.floor(top / ROW_HEIGHT);
  const start = Math.max(0, Math.min(firstVisible, rows.length) - EXTRA_ROWS);
  const end = Math.min(
    rows.length,
    firstVisible + Math.ceil(height / ROW_HEIGHT) + EXTRA_ROWS,
  );
  const isDrawn = start <= current && current < end;

  useLayoutEffect(() => {
    const list = box.current;
    if (!list || current < 0) return;
    const y = current * ROW_HEIGHT;
    const needed = hasInspector ? list.clientHeight / 2 : ROW_HEIGHT;
    const isBelow = y + needed > list.scrollTop + list.clientHeight;
    if (y >= list.scrollTop && !isBelow) return;
    list.scrollTop = hasInspector
      ? y
      : Math.max(0, y - Math.round(list.clientHeight / 3));
  }, [current, hasInspector]);

  useLayoutEffect(() => {
    const measure = (): void => {
      setHeight(box.current?.clientHeight || FIRST_HEIGHT);
      if (opened.current) setOpenedHeight(opened.current.offsetHeight);
    };
    const observer = new ResizeObserver(measure);
    for (const { current: element } of [box, opened])
      if (element) observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
    };
  }, [current, hasInspector, isDrawn]);

  return (
    <div
      ref={box}
      className="step-list"
      role="region"
      aria-label="Steps"
      tabIndex={0}
      onScroll={(event) => {
        // Whole rows, so most scroll events change nothing.
        const rowsAbove = event.currentTarget.scrollTop / ROW_HEIGHT;
        setTop(Math.floor(rowsAbove) * ROW_HEIGHT);
      }}
    >
      {rows.length === 0 && <Empty>No steps of this kind.</Empty>}
      <ol
        style={{
          paddingTop: start * ROW_HEIGHT + (current < start ? extra : 0),
          paddingBottom:
            (rows.length - end) * ROW_HEIGHT + (current >= end ? extra : 0),
        }}
      >
        {rows.slice(start, end).map((row, index) => (
          <li
            key={row.first}
            aria-posinset={start + index + 1}
            aria-setsize={rows.length}
          >
            <StepRow
              row={row}
              replay={replay}
              selected={start + index === current}
              select={select}
            />
            {start + index === current && hasInspector && (
              <div ref={opened}>{inspector}</div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
