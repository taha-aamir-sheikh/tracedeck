import type { SessionList, SessionRow } from "@tracedeck/server";
import { useDeferredValue, useMemo, useState } from "react";
import { apiPath, inRange, useApi, type Filter, type Range } from "../api.js";
import {
  ACTIVE_TIME,
  API_PRICES,
  count,
  dateTime,
  duration,
  sessionValue,
} from "../format.js";
import { LogText, PlaceName, sessionTitle, useNames } from "../names.js";
import { Link, navigate, sessionPath } from "../router.js";
import {
  CutCell,
  Empty,
  Help,
  Loaded,
  StackRow,
  TablePanel,
  Tip,
  useNarrow,
} from "../ui.js";
import { ExportButtons } from "./ExportButtons.js";
import {
  COLUMNS,
  isNumberColumn,
  sortSessions,
  type Sort,
} from "./sortSessions.js";

const PAGE_SIZE = 50;

/** No prompt and no cost: nothing happened worth a row. */
const isEmptySession = ({ prompts, valueUsd }: SessionRow): boolean =>
  prompts.length === 0 && valueUsd === 0;

function Title(session: SessionRow) {
  const names = useNames();
  return (
    <LogText text={sessionTitle(names, session)} project={session.project} />
  );
}

interface ActiveProps {
  readonly session: SessionRow;
  readonly range: Range;
}

/** Active time in the chosen period, marked when the session also ran before it. */
export function Active({ session, range }: ActiveProps) {
  const inPeriod = `${duration(session.activeMs)} ${inRange(range)}`;
  return (
    <>
      {duration(session.activeMs)}
      {session.partial && (
        <Tip
          className="partial"
          text={`${duration(session.totalActiveMs)} active in total · ${inPeriod}`}
        >
          partial
        </Tip>
      )}
    </>
  );
}

const Status = ({ running }: SessionRow) =>
  running ? (
    <span className="status">
      <span className="dot" aria-hidden="true" /> Running
    </span>
  ) : (
    <span className="status idle">Idle</span>
  );

type SessionProps = ActiveProps;

function Row({ session, range }: SessionProps) {
  const names = useNames();
  const { errors } = session;
  const path = sessionPath(session.id);
  return (
    <tr
      className="clickable"
      onClick={() => {
        navigate(path);
      }}
    >
      <CutCell full={names.text(sessionTitle(names, session), session.project)}>
        <Link to={path}>
          <Title {...session} />
        </Link>
      </CutCell>
      <td>
        <PlaceName name={names.project(session.project)} />
      </td>
      <td className="number">{dateTime(session.startedAt)}</td>
      <td className="number">
        <Active session={session} range={range} />
      </td>
      <td className="number">{count(session.prompts.length)}</td>
      <td className={errors.length > 0 ? "number danger" : "number"}>
        {count(errors.length)}
      </td>
      <td className="number value">{sessionValue(session)}</td>
      <td>
        <Status {...session} />
      </td>
    </tr>
  );
}

function Stacked({ session }: SessionProps) {
  const names = useNames();
  return (
    <StackRow
      to={sessionPath(session.id)}
      title={<Title {...session} />}
      facts={[
        names.project(session.project),
        dateTime(session.startedAt),
        `${duration(session.activeMs)} active${session.partial ? " (partial)" : ""}`,
      ]}
      value={sessionValue(session)}
      status={<Status {...session} />}
    />
  );
}

interface SortProps {
  readonly sort: Sort;
  readonly setSort: (sort: Sort) => void;
}

function TableHead({ sort, setSort }: SortProps) {
  const order = sort.descending ? "descending" : "ascending";
  return (
    <thead>
      <tr>
        {COLUMNS.map(({ name }) => {
          const isActive = sort.column === name;
          const isNumber = isNumberColumn(name);
          return (
            <th
              key={name}
              className={isNumber ? "number" : undefined}
              aria-sort={isActive ? order : undefined}
            >
              <button
                type="button"
                onClick={() => {
                  // Numbers start with the largest, names with "a".
                  const descending = isActive ? !sort.descending : isNumber;
                  setSort({ column: name, descending });
                }}
              >
                {name}
                <span className="arrow" aria-hidden="true">
                  {isActive && (sort.descending ? "↓" : "↑")}
                </span>
              </button>
              {name === "Duration" && <Help text={ACTIVE_TIME} />}
              {name === "Value" && <Help text={API_PRICES} />}
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

const SortSelect = ({ sort, setSort }: SortProps) => (
  <label className="sort">
    Sort by
    <select
      value={sort.column}
      onChange={({ target }) => {
        const column = target.value;
        setSort({ column, descending: isNumberColumn(column) });
      }}
    >
      {COLUMNS.map(({ name }) => (
        <option key={name}>{name}</option>
      ))}
    </select>
  </label>
);

interface SessionsProps {
  readonly sessions: readonly SessionRow[];
  readonly range: Range;
}

function Sessions({ sessions, range }: SessionsProps) {
  const isNarrow = useNarrow();
  const [sort, setSort] = useState<Sort>({
    column: "Started",
    descending: true,
  });
  const [wantedPage, setPage] = useState(0);
  const sorted = useMemo(() => sortSessions(sessions, sort), [sessions, sort]);
  const lastPage = Math.ceil(sorted.length / PAGE_SIZE) - 1;
  const page = Math.min(wantedPage, lastPage);
  const first = page * PAGE_SIZE;
  const shown = sorted.slice(first, first + PAGE_SIZE);
  const changeSort = (next: Sort): void => {
    setSort(next);
    setPage(0);
  };
  return (
    <div>
      {isNarrow ? (
        <>
          <SortSelect sort={sort} setSort={changeSort} />
          <ul className="panel" aria-label="Sessions">
            {shown.map((session) => (
              <Stacked key={session.id} session={session} range={range} />
            ))}
          </ul>
        </>
      ) : (
        <TablePanel label="Sessions" className="sessions-table">
          <TableHead sort={sort} setSort={changeSort} />
          <tbody>
            {shown.map((session) => (
              <Row key={session.id} session={session} range={range} />
            ))}
          </tbody>
        </TablePanel>
      )}
      {lastPage > 0 && (
        <nav className="pager" aria-label="Pages of sessions">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => {
              setPage(page - 1);
            }}
          >
            Previous
          </button>
          <p role="status">
            {count(first + 1)}–{count(first + shown.length)} of{" "}
            {count(sorted.length)}
          </p>
          <button
            type="button"
            disabled={page === lastPage}
            onClick={() => {
              setPage(page + 1);
            }}
          >
            Next
          </button>
        </nav>
      )}
    </div>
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
  const path = apiPath("sessions", filter, wanted);
  const state = useApi<SessionList>(path);
  const [showsEmpty, setShowsEmpty] = useState(false);
  const all = state.data?.sessions;
  const empty = all?.filter(isEmptySession).length ?? 0;
  const listed = useMemo(
    () => (showsEmpty ? all : all?.filter((one) => !isEmptySession(one))),
    [all, showsEmpty],
  );
  const found = listed?.length;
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
        {empty > 0 && (
          <button
            type="button"
            onClick={() => {
              setShowsEmpty(!showsEmpty);
            }}
          >
            {`${showsEmpty ? "Hide" : "Show"} ${count(empty)} empty ${empty === 1 ? "session" : "sessions"}`}
          </button>
        )}
      </div>
      <Loaded state={state} what="the sessions" rows={8}>
        {({ sessions }) =>
          (listed ?? sessions).length > 0 ? (
            <>
              {/* Exports hold empty sessions too, as they are part of the record. */}
              <ExportButtons sessions={sessions} filter={filter} />
              <Sessions sessions={listed ?? sessions} range={filter.range} />
            </>
          ) : (
            <Empty>
              {sessions.length > 0
                ? "Only empty sessions here, without a prompt or cost."
                : wanted === ""
                  ? "No sessions in this period."
                  : "No session matches this search in the chosen period and project."}
            </Empty>
          )
        }
      </Loaded>
    </>
  );
}
