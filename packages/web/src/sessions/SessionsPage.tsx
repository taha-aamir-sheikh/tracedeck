import type { SessionList, SessionRow } from "@tracedeck/server";
import { useDeferredValue, useState } from "react";
import { apiPath, useApi, type Filter } from "../api.js";
import { count, dateTime, duration, usd } from "../format.js";
import { useNames } from "../names.js";
import { Link, navigate, sessionPath } from "../router.js";
import { Empty, Loaded, TablePanel } from "../ui.js";

interface Column {
  readonly name: string;
  readonly sortBy: (session: SessionRow) => string | number;
  readonly number?: boolean;
}

const COLUMNS: readonly Column[] = [
  { name: "Title", sortBy: ({ title }) => (title ?? "").toLowerCase() },
  { name: "Project", sortBy: ({ project }) => project.toLowerCase() },
  { name: "Started", sortBy: ({ startedAt }) => startedAt, number: true },
  { name: "Duration", sortBy: ({ activeMs }) => activeMs, number: true },
  { name: "Prompts", sortBy: ({ prompts }) => prompts.length, number: true },
  { name: "Errors", sortBy: ({ errors }) => errors.length, number: true },
  { name: "Value", sortBy: ({ valueUsd }) => valueUsd, number: true },
  { name: "Status", sortBy: ({ running }) => (running ? 0 : 1) },
];

interface Sort {
  readonly column: string;
  readonly descending: boolean;
}

export function sortSessions(
  sessions: readonly SessionRow[],
  { column, descending }: Sort,
): SessionRow[] {
  const sortBy = COLUMNS.find(({ name }) => name === column)?.sortBy;
  if (!sortBy) return [...sessions];
  const direction = descending ? -1 : 1;
  return [...sessions].sort((a, b) => {
    const [x, y] = [sortBy(a), sortBy(b)];
    if (x === y) return 0;
    return x < y ? -direction : direction;
  });
}

function Row({ session }: { readonly session: SessionRow }) {
  const names = useNames();
  const { id, title, project, running, errors } = session;
  const path = sessionPath(id);
  return (
    <tr
      className="clickable"
      onClick={() => {
        navigate(path);
      }}
    >
      <td className="text">
        <Link to={path}>
          {title === null ? "No prompt" : names.text(title, project)}
        </Link>
      </td>
      <td>{names.project(project)}</td>
      <td className="number">{dateTime(session.startedAt)}</td>
      <td className="number">{duration(session.activeMs)}</td>
      <td className="number">{count(session.prompts.length)}</td>
      <td className={errors.length > 0 ? "number danger" : "number"}>
        {count(errors.length)}
      </td>
      <td className="number">{usd(session.valueUsd)}</td>
      <td>
        {running ? (
          <span className="status">
            <span className="dot" aria-hidden="true" /> Running
          </span>
        ) : (
          <span className="status idle">Idle</span>
        )}
      </td>
    </tr>
  );
}

function Table({ sessions }: Pick<SessionList, "sessions">) {
  const [sort, setSort] = useState<Sort>({
    column: "Started",
    descending: true,
  });
  return (
    <TablePanel label="Sessions">
      <thead>
        <tr>
          {COLUMNS.map(({ name, number = false }) => {
            const active = sort.column === name;
            const order = sort.descending ? "descending" : "ascending";
            return (
              <th
                key={name}
                className={number ? "number" : undefined}
                aria-sort={active ? order : undefined}
              >
                <button
                  type="button"
                  onClick={() => {
                    // Numbers start with the largest, names with "a".
                    const descending = active ? !sort.descending : number;
                    setSort({ column: name, descending });
                  }}
                >
                  {name}
                  <span className="arrow" aria-hidden="true">
                    {active && (sort.descending ? "↓" : "↑")}
                  </span>
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sortSessions(sessions, sort).map((session) => (
          <Row key={session.id} session={session} />
        ))}
      </tbody>
    </TablePanel>
  );
}

interface SessionsPageProps {
  readonly filter: Filter;
  readonly search: string;
  readonly clearSearch: () => void;
}

export function SessionsPage(props: SessionsPageProps) {
  const { filter, search, clearSearch } = props;
  // Keeps typing smooth when there are many sessions.
  const wanted = useDeferredValue(search.trim());
  const state = useApi<SessionList>(apiPath("sessions", filter, wanted));
  const found = state.data?.sessions.length;
  return (
    <>
      <div className="title-row">
        <h1>Sessions</h1>
        <p className="status-line" role="status">
          {found !== undefined &&
            `${count(found)} ${found === 1 ? "session" : "sessions"}`}
        </p>
        {wanted !== "" && (
          <button type="button" onClick={clearSearch}>
            Clear search
          </button>
        )}
      </div>
      <Loaded state={state} what="the sessions" rows={8}>
        {({ sessions }) =>
          sessions.length > 0 ? (
            <Table sessions={sessions} />
          ) : (
            <Empty>
              {wanted === ""
                ? "No sessions in this period."
                : "No session matches this search in the chosen period and project."}
            </Empty>
          )
        }
      </Loaded>
    </>
  );
}
