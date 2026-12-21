import type { ProjectUse, SummaryData } from "@tracedeck/core";
import type { ReactNode } from "react";
import { useState } from "react";
import type { Loadable } from "../api.js";
import { Meter } from "../charts/Meter.js";
import {
  ago,
  API_PRICES,
  compact,
  count,
  dateTime,
  duration,
  percent,
  usd,
} from "../format.js";
import { PlaceName, useNames } from "../names.js";
import type { Sort } from "../sessions/sortSessions.js";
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

const byValue = ({ usage }: ProjectUse): number => usage.valueUsd;
const byLastActive = ({ lastActiveAt }: ProjectUse): number =>
  Date.parse(lastActiveAt);

interface SortHeaderProps {
  readonly name: string;
  readonly sort: Sort;
  readonly setSort: (sort: Sort) => void;
  readonly children?: ReactNode;
}

function SortHeader({ name, sort, setSort, children }: SortHeaderProps) {
  const isActive = sort.column === name;
  return (
    <th
      className="number"
      aria-sort={
        isActive ? (sort.descending ? "descending" : "ascending") : undefined
      }
    >
      <button
        type="button"
        onClick={() => {
          setSort({ column: name, descending: !isActive || !sort.descending });
        }}
      >
        {name}
        <span className="arrow" aria-hidden="true">
          {isActive && (sort.descending ? "↓" : "↑")}
        </span>
      </button>
      {children}
    </th>
  );
}

const LastActive = ({
  at,
  now,
}: {
  readonly at: string;
  readonly now: string;
}) => (
  <time dateTime={at} title={dateTime(at)}>
    {ago(at, now)}
  </time>
);

function Projects({ projects, now }: Pick<SummaryData, "projects" | "now">) {
  const names = useNames();
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<Sort>({ column: "Value", descending: true });
  const isNarrow = useNarrow();
  if (projects.length === 0) return <Empty>No usage in this period.</Empty>;
  const total = projects.reduce((sum, { usage }) => sum + usage.valueUsd, 0);
  const sortBy = sort.column === "Last active" ? byLastActive : byValue;
  const direction = sort.descending ? 1 : -1;
  const sorted = [...projects].sort(
    (a, b) => (sortBy(b) - sortBy(a)) * direction,
  );
  const shown = all ? sorted : sorted.slice(0, FIRST_ROWS);
  const shareOf = (valueUsd: number): number =>
    total > 0 ? valueUsd / total : 0;
  return (
    <>
      {isNarrow ? (
        <ul className="panel">
          {shown.map(({ project, sessions, activeMs, lastActiveAt, usage }) => (
            <StackRow
              key={project}
              title={names.project(project)}
              facts={[
                `active ${ago(lastActiveAt, now)}`,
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
              <SortHeader name="Last active" sort={sort} setSort={setSort} />
              <th className="number">Sessions</th>
              <th className="number">Active</th>
              <th className="number">Output tokens</th>
              <th>Share of value</th>
              <SortHeader name="Value" sort={sort} setSort={setSort}>
                <Help text={API_PRICES} />
              </SortHeader>
            </tr>
          </thead>
          <tbody>
            {shown.map(
              ({ project, sessions, activeMs, lastActiveAt, usage }) => (
                <tr key={project}>
                  <td className="primary">
                    <PlaceName name={names.project(project)} />
                  </td>
                  <td className="number">
                    <LastActive at={lastActiveAt} now={now} />
                  </td>
                  <td className="number">{count(sessions)}</td>
                  <td className="number">{duration(activeMs)}</td>
                  <td className="number">{compact(usage.tokens.output)}</td>
                  <td>
                    <Meter share={shareOf(usage.valueUsd)} />
                  </td>
                  <td className="number value">{usd(usage.valueUsd)}</td>
                </tr>
              ),
            )}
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
      {({ projects, now }) => <Projects projects={projects} now={now} />}
    </Loaded>
  </Section>
);
