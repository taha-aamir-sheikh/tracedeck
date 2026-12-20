import type { ReplayStep } from "@tracedeck/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { onKeys } from "../shell/useShortcuts.js";
import {
  rowWith,
  timelineRows,
  type StepFilter,
  type TimelineRow,
} from "./steps.js";

export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

/** Browsers block pages that change their address too often, as fast playing would. */
const ADDRESS_DELAY_MS = 300;

export const stepInAddress = (): number | null =>
  Number(/^#step-(\d{1,9})$/.exec(location.hash)?.[1] ?? 0) || null;

const isError = ({ kind }: ReplayStep): boolean => kind === "error";

/** Buttons and links keep their own use of the space bar, except the steps themselves. */
const usesSpace = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest("button, a, summary") !== null &&
  target.closest(".step") === null;

export interface Replay {
  readonly rows: readonly TimelineRow[];
  readonly selected: number;
  /** Opens a step, and shows all steps if the filter leaves it out. */
  readonly select: (number: number) => void;
  readonly filter: StepFilter;
  readonly setFilter: (filter: StepFilter) => void;
  readonly playing: boolean;
  readonly togglePlay: () => void;
  readonly speed: Speed;
  readonly setSpeed: (speed: Speed) => void;
}

/** The state of a replay: which step is open, what is shown, and whether it plays. */
export function useReplay(steps: readonly ReplayStep[]): Replay {
  const [wanted, setWanted] = useState(() => stepInAddress() ?? 1);
  const [filter, setFilter] = useState<StepFilter>("all");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const rows = useMemo(() => timelineRows(steps, filter), [steps, filter]);
  const selected = Math.min(Math.max(wanted, 1), Math.max(steps.length, 1));

  const select = useCallback(
    (number: number) => {
      if (!rowWith(rows, number)) setFilter("all");
      setWanted(number);
    },
    [rows],
  );

  const move = useCallback(
    (direction: 1 | -1): boolean => {
      const row =
        direction === 1
          ? rows.find(({ first }) => first > selected)
          : rows.findLast(({ last }) => last < selected);
      if (row) setWanted(row.first);
      return row !== undefined;
    },
    [rows, selected],
  );

  const togglePlay = useCallback(() => {
    const isAtEnd = !rows.some(({ first }) => first > selected);
    if (!playing && isAtEnd && rows[0]) setWanted(rows[0].first);
    setPlaying(!playing);
  }, [playing, rows, selected]);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (!move(1)) setPlaying(false);
    }, 1000 / speed);
    return () => {
      clearTimeout(timer);
    };
  }, [playing, speed, move]);

  useEffect(() => {
    if ((stepInAddress() ?? 1) === selected) return;
    const timer = setTimeout(() => {
      history.replaceState(null, "", `#step-${selected}`);
    }, ADDRESS_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [selected]);

  useEffect(() => {
    const follow = (): void => {
      const number = stepInAddress();
      if (number !== null) select(number);
    };
    addEventListener("hashchange", follow);
    return () => {
      removeEventListener("hashchange", follow);
    };
  }, [select]);

  useEffect(
    () =>
      onKeys((event) => {
        if (event.key === "j") move(1);
        else if (event.key === "k") move(-1);
        else if (event.key === "e") {
          // After the last error it starts again with the first.
          const later = steps.findIndex(
            (step, index) => index >= selected && isError(step),
          );
          const index = later < 0 ? steps.findIndex(isError) : later;
          if (index >= 0) select(index + 1);
        } else if (event.key === " " && !usesSpace(event.target)) {
          // Otherwise the page would scroll.
          event.preventDefault();
          togglePlay();
        }
      }),
    [steps, selected, move, select, togglePlay],
  );

  return {
    rows,
    selected,
    select,
    filter,
    setFilter,
    playing,
    togglePlay,
    speed,
    setSpeed,
  };
}
