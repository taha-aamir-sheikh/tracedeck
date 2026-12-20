import type { Excerpt, ReplayStep } from "@tracedeck/core";
import type { SessionReplay } from "@tracedeck/server";
import type { ReactNode } from "react";
import { compact, count } from "../format.js";
import { LogText, PlaceName, useNames } from "../names.js";
import { DiffView } from "./DiffView.js";
import {
  fileName,
  isComplete,
  newTokens,
  offset,
  type TimelineRow,
} from "./steps.js";

interface PartProps {
  readonly name: string;
  readonly children: ReactNode;
}

const Part = ({ name, children }: PartProps) => (
  <div className="inspector-part">
    <h3>{name}</h3>
    {children}
  </div>
);

interface OutputProps {
  readonly output: Excerpt;
  readonly project: string;
}

function Output({ output, project }: OutputProps) {
  const { head, hiddenLines, tail } = output;
  if (head === "") return <p className="note">Nothing.</p>;
  return (
    <pre className="code">
      <LogText text={head} project={project} />
      {hiddenLines > 0 && (
        <span className="cut">… {count(hiddenLines)} lines hidden</span>
      )}
      <LogText text={tail} project={project} />
    </pre>
  );
}

interface StepProps {
  readonly step: ReplayStep;
  readonly replay: SessionReplay;
  readonly select: (number: number) => void;
}

interface StepLinkProps extends Omit<StepProps, "step"> {
  readonly number: number;
}

function StepLink({ number, replay, select }: StepLinkProps) {
  const names = useNames();
  const step = replay.steps[number - 1];
  return (
    <button
      type="button"
      className="step-link"
      onClick={() => {
        select(number);
      }}
    >
      <span className="step-number">step {number}</span>
      <span>
        {step?.file ? (
          <PlaceName name={fileName(step.file, replay, names)} />
        ) : (
          <LogText text={step?.title ?? ""} project={replay.project} />
        )}
      </span>
    </button>
  );
}

function ErrorDetails({ step, replay, select }: StepProps) {
  const { output, call, fix } = step;
  return (
    <>
      {output && (
        <Part name="Message">
          <Output output={output} project={replay.project} />
        </Part>
      )}
      {call !== null && (
        <>
          <Part name="Failed call">
            <StepLink number={call} replay={replay} select={select} />
          </Part>
          <Part name="Worked again in">
            {fix === null ? (
              <p className="note">
                {isComplete(replay)
                  ? "No later step. It was not run again, or failed again."
                  : "Not known until all steps have loaded."}
              </p>
            ) : (
              <StepLink number={fix} replay={replay} select={select} />
            )}
          </Part>
        </>
      )}
    </>
  );
}

const TEXT_NAMES: Partial<Record<ReplayStep["kind"], string>> = {
  prompt: "Prompt",
  reply: "Reply",
  run: "Command",
};

function Details(props: StepProps) {
  const { step, replay, select } = props;
  const names = useNames();
  const { project } = replay;
  const { kind, text, file, diff, output, failed } = step;
  if (kind === "error") return <ErrorDetails {...props} />;
  const number = replay.steps.indexOf(step) + 1;
  const error = replay.steps.findIndex(({ call }) => call === number) + 1;
  const isProse = kind === "prompt" || kind === "reply";
  return (
    <>
      {failed && (
        <p className="note">
          This call failed or was denied
          {kind === "edit" && ", so the file was not changed"}.
        </p>
      )}
      {file !== null && (
        <Part name="File">
          <p className="file-line">
            <span className="path">
              <PlaceName name={fileName(file, replay, names)} />
            </span>
            {diff && (
              <>
                <span className="added">+{count(diff.added)}</span>
                <span className="removed">-{count(diff.removed)}</span>
              </>
            )}
          </p>
        </Part>
      )}
      {text !== "" && (
        <Part name={TEXT_NAMES[kind] ?? "Input"}>
          <pre className={isProse ? "prose" : "code"}>
            <LogText text={text} project={project} />
          </pre>
        </Part>
      )}
      {diff && (
        <Part name="Change">
          <DiffView diff={diff} project={project} />
        </Part>
      )}
      {error > 0 && (
        <Part name="Error">
          <StepLink number={error} replay={replay} select={select} />
        </Part>
      )}
      {output && kind !== "edit" && (
        <Part name="Output">
          <Output output={output} project={project} />
        </Part>
      )}
    </>
  );
}

interface InspectorProps {
  readonly row: TimelineRow;
  readonly selected: number;
  readonly replay: SessionReplay;
  readonly select: (number: number) => void;
}

/** Everything about the selected step. */
export function Inspector(props: InspectorProps) {
  const { row, selected, replay, select } = props;
  const { steps, startedAt } = replay;
  const step = steps[selected - 1];
  if (!step) return null;
  const tokens = newTokens(step);
  const reads = row.last - row.first + 1;
  return (
    <section className="inspector" aria-label="Selected step" tabIndex={0}>
      <header>
        <h2>
          Step {count(selected)} of {count(replay.totalSteps)}
        </h2>
        <p className="status-line">
          <span className={`tag ${step.kind}`}>{step.kind}</span>{" "}
          {offset(step.at, startedAt)}
          {tokens > 0 && ` · ${compact(tokens)} new tokens`}
        </p>
      </header>
      {reads > 1 && (
        <Part name={`${reads} reads in a row`}>
          <ul className="reads">
            {Array.from({ length: reads }, (_read, index) => (
              <li
                key={index}
                aria-current={row.first + index === selected || undefined}
              >
                <StepLink
                  number={row.first + index}
                  replay={replay}
                  select={select}
                />
              </li>
            ))}
          </ul>
        </Part>
      )}
      <Details key={selected} step={step} replay={replay} select={select} />
    </section>
  );
}
