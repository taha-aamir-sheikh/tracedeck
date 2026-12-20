import type { RunningSession } from "@tracedeck/server";
import { Meter } from "../charts/Meter.js";
import { Sparkline } from "../charts/Sparkline.js";
import { duration } from "../format.js";
import { useLive } from "../live.js";
import { useNames } from "../names.js";
import { Link, sessionPath } from "../router.js";
import { Empty, Loading, Section, TablePanel } from "../ui.js";

function Row({ session }: { readonly session: RunningSession }) {
  const names = useNames();
  const { id, project, task, contextFill, activity, durationMs } = session;
  return (
    <tr>
      <td className="dot-cell">
        <span className="dot" />
        <span className="sr-only">Running</span>
      </td>
      <td>{names.project(project)}</td>
      <td className="text">
        {task === null ? "No prompt yet" : names.text(task, project)}
      </td>
      <td>
        {contextFill === null ? "Unknown" : <Meter share={contextFill} warns />}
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

interface RunningProps {
  readonly project: string | null;
}

function Running({ project }: RunningProps) {
  const { running, status } = useLive();
  if (status === "stopped" || (running === null && status === "reconnecting"))
    return (
      <div className="failed" role="alert">
        <p>
          {status === "stopped"
            ? "Live updates have stopped. Start TraceDeck again in your terminal."
            : "The live connection was lost. Trying to connect again."}
        </p>
      </div>
    );
  if (running === null) return <Loading what="running sessions" rows={2} />;
  const shown = running.filter(
    (session) => project === null || session.project === project,
  );
  if (shown.length === 0)
    return <Empty>No session was active in the last 2 minutes.</Empty>;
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

export const RunningPanel = ({ project }: RunningProps) => (
  <Section title="Running now">
    <Running project={project} />
  </Section>
);
