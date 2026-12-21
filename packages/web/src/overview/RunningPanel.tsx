import type { RunningSession } from "@tracedeck/server";
import { Meter } from "../charts/Meter.js";
import { Sparkline } from "../charts/Sparkline.js";
import { clock, duration } from "../format.js";
import { useLive } from "../live.js";
import { numbered } from "@tracedeck/core/export";
import { LogText, PlaceName, useNames, type Names } from "../names.js";
import { Link, sessionPath } from "../router.js";
import {
  CutCell,
  Empty,
  Loading,
  Section,
  StackRow,
  TablePanel,
  useNarrow,
} from "../ui.js";

const Running = () => (
  <span className="status">
    <span className="dot" aria-hidden="true" /> Running
  </span>
);

/** The latest prompt, or "Session 14" while names are hidden, as prompts tell what one works on. */
const taskOf = (names: Names, { task, number }: RunningSession): string =>
  names.hidden ? numbered(number) : (task ?? "No prompt yet");

function Task(session: RunningSession) {
  const names = useNames();
  return <LogText text={taskOf(names, session)} project={session.project} />;
}

const Context = ({ contextFill }: RunningSession) =>
  contextFill === null ? "Unknown" : <Meter share={contextFill} warns />;

function Stacked({ session }: { readonly session: RunningSession }) {
  const names = useNames();
  return (
    <StackRow
      to={sessionPath(session.id)}
      title={<Task {...session} />}
      facts={[
        names.project(session.project),
        clock(session.startedAt),
        duration(session.durationMs),
      ]}
      value={<Context {...session} />}
      status={<Running />}
    />
  );
}

function Row({ session }: { readonly session: RunningSession }) {
  const names = useNames();
  const { id, project, activity, durationMs } = session;
  return (
    <tr>
      <td className="dot-cell">
        <span className="dot" />
        <span className="sr-only">Running</span>
      </td>
      <td className="primary">
        <PlaceName name={names.project(project)} />
      </td>
      <CutCell full={names.text(taskOf(names, session), project)}>
        <Task {...session} />
      </CutCell>
      <td>
        <Context {...session} />
      </td>
      <td>
        <Sparkline values={activity} label="Output over the last 30 minutes" />
      </td>
      <td className="number">{duration(durationMs)}</td>
      <td className="action">
        <Link to={sessionPath(id)}>Open replay</Link>
      </td>
    </tr>
  );
}

interface RunningPanelProps {
  readonly project: string | null;
}

function RunningSessions({ project }: RunningPanelProps) {
  const { running, status } = useLive();
  const isNarrow = useNarrow();
  // The banner above the page says when TraceDeck stopped, so this stays quiet.
  if (running === null && status === "stopped")
    return <Empty>Not known while TraceDeck is stopped.</Empty>;
  if (running === null && status === "reconnecting")
    return (
      <div className="failed" role="alert">
        <p>The live connection was lost. Trying to connect again.</p>
      </div>
    );
  if (running === null) return <Loading what="running sessions" rows={2} />;
  const shown = running.filter(
    (session) => project === null || session.project === project,
  );
  if (shown.length === 0)
    return <Empty>No session was active in the last 2 minutes.</Empty>;
  if (isNarrow)
    return (
      <ul className="panel" aria-label="Running now">
        {shown.map((session) => (
          <Stacked key={session.id} session={session} />
        ))}
      </ul>
    );
  return (
    <TablePanel label="Running now">
      <thead>
        <tr>
          <th>
            <span className="sr-only">Status</span>
          </th>
          <th>Project</th>
          <th>Current task</th>
          <th>Context</th>
          <th>Activity</th>
          <th className="number">Duration</th>
          <th>
            <span className="sr-only">Action</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {shown.map((session) => (
          <Row key={session.id} session={session} />
        ))}
      </tbody>
    </TablePanel>
  );
}

export const RunningPanel = ({ project }: RunningPanelProps) => (
  <Section title="Running now">
    <RunningSessions project={project} />
  </Section>
);
