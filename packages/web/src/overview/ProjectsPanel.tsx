import type { SummaryData } from "@tracedeck/core";
import { useState } from "react";
import type { Loadable } from "../api.js";
import { Meter } from "../charts/Meter.js";
import { compact, count, duration, usd } from "../format.js";
import { useNames } from "../names.js";
import { Empty, Loaded, Section, TablePanel } from "../ui.js";

const FIRST_ROWS = 10;

function Projects({ projects }: Pick<SummaryData, "projects">) {
  const names = useNames();
  const [all, setAll] = useState(false);
  if (projects.length === 0) return <Empty>No usage in this period.</Empty>;
  const total = projects.reduce((sum, { usage }) => sum + usage.valueUsd, 0);
  const shown = all ? projects : projects.slice(0, FIRST_ROWS);
  return (
    <>
      <TablePanel label="Projects">
        <thead>
          <tr>
            <th>Project</th>
            <th className="number">Sessions</th>
            <th className="number">Active</th>
            <th className="number">Output tokens</th>
            <th>Share of value</th>
            <th className="number">Value</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ project, sessions, activeMs, usage }) => (
            <tr key={project}>
              <td>{names.project(project)}</td>
              <td className="number">{count(sessions)}</td>
              <td className="number">{duration(activeMs)}</td>
              <td className="number">{compact(usage.tokens.output)}</td>
              <td>
                <Meter share={total > 0 ? usage.valueUsd / total : 0} />
              </td>
              <td className="number">{usd(usage.valueUsd)}</td>
            </tr>
          ))}
        </tbody>
      </TablePanel>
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
