import { activeUntil } from "@tracedeck/core/spans";
import type { SessionReplay } from "@tracedeck/server";
import { useEffect, useMemo, useRef } from "react";
import { inRange, useApi, type Loadable, type Range } from "../api.js";
import { ACTIVE_TIME, API_PRICES, count, duration } from "../format.js";
import { useLive } from "../live.js";
import { LogText, sessionTitle, useNames } from "../names.js";
import { Link, navigate } from "../router.js";
import { onKeys } from "../shell/useShortcuts.js";
import {
  CopyButton,
  Empty,
  Failed,
  Help,
  Loaded,
  Loading,
  useNarrow,
} from "../ui.js";
import { FilesPanel } from "./FilesPanel.js";
import { Inspector } from "./Inspector.js";
import { Scrubber } from "./Scrubber.js";
import { StepList } from "./StepList.js";
import {
  changedFiles,
  fileName,
  isComplete,
  rowWith,
  sessionFacts,
  summaryText,
} from "./steps.js";
import { SPEEDS, stepInAddress, useReplay, type Replay } from "./useReplay.js";

const FILTERS = [
  ["all", "All"],
  ["prompt", "Prompts"],
  ["edit", "Edits"],
  ["error", "Errors"],
] as const;

interface PartProps {
  readonly replay: SessionReplay;
  readonly state: Replay;
}

/** The period chosen above, as the list that this session was opened from shows it. */
export interface Period {
  readonly since: string;
  readonly range: Range;
}

interface HeaderProps {
  readonly replay: SessionReplay;
  /** Null while the wanted step has not loaded yet. */
  readonly select: ((number: number) => void) | null;
  readonly period: Period | null;
}

/** The part of a session's active time in the period, if it also ran before. */
function inPeriod(replay: SessionReplay, period: Period | null): string | null {
  if (period === null || replay.startedAt >= period.since) return null;
  const before = activeUntil(replay.spans, Date.parse(period.since));
  return `${duration(replay.activeMs - before)} ${inRange(period.range)}`;
}

function Header({ replay, select, period }: HeaderProps) {
  const names = useNames();
  const { project, steps } = replay;
  const firstError = steps.findIndex(({ kind }) => kind === "error") + 1;
  const title = sessionTitle(names, replay);
  const part = inPeriod(replay, period);
  return (
    <header className="replay-header">
      <div className="replay-title">
        <h1 className="session-title">
          <LogText text={title} project={project} />
        </h1>
        <div className="actions">
          <button
            type="button"
            disabled={firstError === 0 || select === null}
            onClick={() => select?.(firstError)}
          >
            Jump to first error
          </button>
          <CopyButton
            label="Copy summary"
            disabled={!isComplete(replay)}
            text={() => summaryText(replay, names)}
            onFailure="Copying is blocked"
          />
        </div>
      </div>
      <dl className="facts">
        {sessionFacts(replay, names).map(([name, value]) => (
          <div key={name}>
            <dt>
              {name}
              {name === "Duration" && <Help text={ACTIVE_TIME} />}
              {name === "Value" && <Help text={API_PRICES} />}
            </dt>
            <dd>
              {value}
              {name === "Duration" && part !== null && <small>{part}</small>}
            </dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

function Filters({ replay, state }: PartProps) {
  const names = useNames();
  const group = useRef<HTMLDivElement>(null);
  const { filter, setFilter } = state;
  useEffect(
    () =>
      onKeys(({ key }) => {
        if (key !== "f") return;
        const buttons = [...(group.current?.querySelectorAll("button") ?? [])];
        const pressed = buttons.find((button) => button.ariaPressed === "true");
        (pressed ?? buttons[0])?.focus();
      }),
    [],
  );
  return (
    <div className="filters">
      <div
        ref={group}
        className="segments"
        role="group"
        aria-label="Steps to show"
      >
        {FILTERS.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            aria-pressed={filter === kind}
            disabled={!isComplete(replay) && kind !== "all"}
            onClick={() => {
              setFilter(kind);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {typeof filter !== "string" && (
        <button
          type="button"
          className="file-filter"
          onClick={() => {
            setFilter("all");
          }}
        >
          <span className="sr-only">Stop showing only</span>
          <span className="path">{fileName(filter.file, replay, names)}</span>
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}

const Player = ({ state }: Pick<PartProps, "state">) => (
  <div className="player">
    <button type="button" className="play" onClick={state.togglePlay}>
      {state.playing ? "Pause" : "Play"}
    </button>
    <div className="segments" role="group" aria-label="Speed">
      {SPEEDS.map((speed) => (
        <button
          key={speed}
          type="button"
          aria-pressed={state.speed === speed}
          onClick={() => {
            state.setSpeed(speed);
          }}
        >
          {speed}x
        </button>
      ))}
    </div>
  </div>
);

interface RestProps {
  readonly replay: SessionReplay;
  readonly rest: Loadable<SessionReplay>;
}

/** Stands where the scrubber will be, so nothing moves when the rest arrives. */
const Rest = ({ replay: { totalSteps }, rest }: RestProps) =>
  rest.failed ? (
    <Failed what="the rest of this session" onRetry={rest.reload} />
  ) : (
    <p className="rest note" role="status">
      Loading all {count(totalSteps)} steps
    </p>
  );

function Steps({ replay, state, rest }: PartProps & RestProps) {
  const { steps } = replay;
  const { rows, selected, select } = state;
  const isNarrow = useNarrow();
  const files = useMemo(() => changedFiles(steps), [steps]);
  const inspector = (
    <Inspector
      row={rowWith(rows, selected) ?? { first: selected, last: selected }}
      selected={selected}
      replay={replay}
      select={select}
    />
  );
  return (
    <div className="replay">
      <Filters replay={replay} state={state} />
      <StepList
        rows={rows}
        replay={replay}
        selected={selected}
        select={select}
        inspector={isNarrow ? inspector : null}
      />
      <div className="replay-side">
        {!isNarrow && inspector}
        {isComplete(replay) && (
          <FilesPanel
            files={files}
            replay={replay}
            filter={state.filter}
            setFilter={state.setFilter}
          />
        )}
      </div>
      <div className="replay-bottom">
        <Player state={state} />
        {isComplete(replay) ? (
          <Scrubber
            steps={steps}
            spans={replay.spans}
            project={replay.project}
            activeMs={replay.activeMs}
            selected={selected}
            select={select}
          />
        ) : (
          <Rest replay={replay} rest={rest} />
        )}
      </div>
    </div>
  );
}

interface ViewProps extends RestProps {
  readonly period: Period | null;
}

function ReplayView({ replay, rest, period }: ViewProps) {
  const state = useReplay(replay.steps);
  const { hidden } = useNames();
  return (
    <>
      <Header replay={replay} select={state.select} period={period} />
      {replay.steps.length === 0 ? (
        <Empty>This session has no steps to replay.</Empty>
      ) : (
        <>
          {/* Masking covers names only, not what was typed or written. */}
          {hidden && (
            <p className="note">
              Prompts and code stay visible. Check before you share a
              screenshot.
            </p>
          )}
          <Steps replay={replay} state={state} rest={rest} />
        </>
      )}
    </>
  );
}

/** A link can open a step that is not among the first ones. */
const WaitForStep = ({ replay, rest, period }: ViewProps) => (
  <>
    <Header replay={replay} select={null} period={period} />
    {rest.failed ? (
      <Failed what="this step" onRetry={rest.reload} />
    ) : (
      <Loading what="this step" rows={8} />
    )}
  </>
);

interface ReplayPageProps {
  readonly id: string;
  readonly period?: Period | null;
}

export function ReplayPage({ id, period = null }: ReplayPageProps) {
  const { running } = useLive();
  // Only a session that still runs gets new steps.
  const follows = running?.some((session) => session.id === id) === true;
  const path = `/api/sessions/${encodeURIComponent(id)}`;
  const start = useApi<SessionReplay>(`${path}?part=start`, false);
  const needsRest = start.data !== null && (follows || !isComplete(start.data));
  const rest = useApi<SessionReplay>(needsRest ? path : null, follows);
  useEffect(
    () =>
      onKeys(({ key }) => {
        if (key === "Escape") navigate("/sessions");
      }),
    [],
  );
  return (
    <>
      <p className="back">
        <Link to="/sessions">All sessions</Link>
      </p>
      {start.missing ? (
        <Empty>This session is not in the logs.</Empty>
      ) : (
        <Loaded state={start} what="this session" rows={8}>
          {(first) => {
            const replay = rest.data ?? first;
            const isWaiting =
              !isComplete(replay) &&
              (stepInAddress() ?? 1) > replay.steps.length;
            return isWaiting ? (
              <WaitForStep replay={replay} rest={rest} period={period} />
            ) : (
              <ReplayView replay={replay} rest={rest} period={period} />
            );
          }}
        </Loaded>
      )}
    </>
  );
}
