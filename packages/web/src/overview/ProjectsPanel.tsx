import type { SummaryData } from "@tracedeck/core";
import { useState } from "react";
import type { Loadable } from "../api.js";
import { Meter } from "../charts/Meter.js";
import {
  API_PRICES,
  compact,
  count,
  duration,
  percent,
  usd,
} from "../format.js";
import { PlaceName, useNames } from "../names.js";
import {
  Empty,
  Loaded,
  Help,
  Section,
  StackRow,
  TablePanel,
  useNarrow,
} from "../ui.js";

const FIRST_ROWS = 10;

function Projects({ projects }: Pick<SummaryData, "projects">) {
  const names = useNames();
  const [all, setAll] = useState(false);
  const isNarrow = useNarrow();
  if (projects.length === 0) return <Empty>No usage in this period.</Empty>;
  const total = projects.reduce((sum, { usage }) => sum + usage.valueUsd, 0);
  const shown = all ? projects : projects.slice(0, FIRST_ROWS);
  const shareOf = (valueUsd: number): number =>
    total > 0 ? valueUsd / total : 0;
  return (
    <>
      {isNarrow ? (
        <ul className="panel">
          {shown.map(({ project, sessions, activeMs, usage }) => (
            <StackRow
              key={project}
              title={names.project(project)}
              facts={[
                `${count(sessions)} ${sessions === 1 ? "session" : "sessions"}`,
                duration(activeMs),
                `${compact(usage.tokens.output)} output tokens`,
              ]}
              value={usd(usage.valueUsd)}
              status={percent(shareOf(usage.valueUsd))}
            />
          ))}
        </ul>
      ) : (
        <TablePanel label="Projects">
          <thead>
            <tr>
              <th>Project</th>
              <th className="number">Sessions</th>
              <th className="number">Active</th>
              <th className="number">Output tokens</th>
              <th>Share of value</th>
              <th className="number">
                Value <Help text={API_PRICES} />
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ project, sessions, activeMs, usage }) => (
              <tr key={project}>
                <td>
                  <PlaceName name={names.project(project)} />
                </td>
                <td className="number">{count(sessions)}</td>
                <td className="number">{duration(activeMs)}</td>
                <td className="number">{compact(usage.tokens.output)}</td>
                <td>
                  <Meter share={shareOf(usage.valueUsd)} />
                </td>
                <td className="number">{usd(usage.valueUsd)}</td>
              </tr>
            ))}
          </tbody>
        </TablePanel>
      )}
      {shown.length < projects.length && (
        <button
          type="button"
          onClick={() => {
            setAll(true);
          }}
        >
          Show all {projects.length} projects
        </button>
      )}
    </>
  );
}

interface ProjectsPanelProps {
  readonly state: Loadable<SummaryData>;
}

export const ProjectsPanel = ({ state }: ProjectsPanelProps) => (
  <Section title="Projects">
    <Loaded state={state} what="the projects">
      {({ projects }) => <Projects projects={projects} />}
    </Loaded>
  </Section>
);
