import type { SessionReplay } from "@tracedeck/server";
import { useEffect, useMemo, useRef } from "react";
import { useApi } from "../api.js";
import { useLive } from "../live.js";
import { LogText, useNames } from "../names.js";
import { Link, navigate } from "../router.js";
import { onKeys } from "../shell/useShortcuts.js";
import { CopyButton, Empty, Loaded, useNarrow } from "../ui.js";
import { FilesPanel } from "./FilesPanel.js";
import { Inspector } from "./Inspector.js";
import { Scrubber } from "./Scrubber.js";
import { StepList } from "./StepList.js";
import {
  changedFiles,
  fileName,
  rowWith,
  sessionFacts,
  summaryText,
} from "./steps.js";
import { SPEEDS, useReplay, type Replay } from "./useReplay.js";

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

function Header({ replay, state }: PartProps) {
  const names = useNames();
  const { title, project, steps } = replay;
  const firstError = steps.findIndex(({ kind }) => kind === "error") + 1;
  return (
    <header className="replay-header">
      <div className="replay-title">
        <h1 className="session-title">
          <LogText
            text={title ?? "Session without a prompt"}
            project={project}
          />
        </h1>
        <div className="actions">
          <button
            type="button"
            disabled={firstError === 0}
            onClick={() => {
              state.select(firstError);
            }}
          >
            Jump to first error
          </button>
          <CopyButton
            label="Copy summary"
            text={() => summaryText(replay, names)}
            onFailure="Copying is blocked"
          />
        </div>
      </div>
      <dl className="facts">
        {sessionFacts(replay, names).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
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

function Steps({ replay, state }: PartProps) {
  const { steps, startedAt } = replay;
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
        <FilesPanel
          files={files}
          replay={replay}
          filter={state.filter}
          setFilter={state.setFilter}
        />
      </div>
      <div className="replay-bottom">
        <Player state={state} />
        <Scrubber
          steps={steps}
          start={startedAt}
          selected={selected}
          select={select}
        />
      </div>
    </div>
  );
}

function ReplayView({ replay }: Pick<PartProps, "replay">) {
  const state = useReplay(replay.steps);
  return (
    <>
      <Header replay={replay} state={state} />
      {replay.steps.length === 0 ? (
        <Empty>This session has no steps to replay.</Empty>
      ) : (
        <Steps replay={replay} state={state} />
      )}
    </>
  );
}

export function ReplayPage({ id }: { readonly id: string }) {
  const { running } = useLive();
  // Only a session that still runs gets new steps.
  const follows = running?.some((session) => session.id === id) === true;
  const path = `/api/sessions/${encodeURIComponent(id)}`;
  const state = useApi<SessionReplay>(path, follows);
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
      {state.missing ? (
        <Empty>This session is not in the logs.</Empty>
      ) : (
        <Loaded state={state} what="this session" rows={8}>
          {(replay) => <ReplayView key={replay.id} replay={replay} />}
        </Loaded>
      )}
    </>
  );
}
