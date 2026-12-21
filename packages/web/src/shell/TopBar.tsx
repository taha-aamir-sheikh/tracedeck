import type { ProjectUse } from "@tracedeck/core";
import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import type { Filter, Range } from "../api.js";
import { planName } from "../limits/LimitsPage.js";
import { useLive, type LiveStatus } from "../live.js";
import { HIDE_NAMES_HELP, useNames } from "../names.js";
import { Link, navigate } from "../router.js";

const RANGES: readonly (readonly [Range, string])[] = [
  ["today", "Today"],
  ["7", "7d"],
  ["30", "30d"],
];

const STATUS: Readonly<Record<LiveStatus, string>> = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  stopped: "Stopped",
  demo: "Demo data",
};

function LiveIndicator() {
  const { status, running } = useLive();
  return (
    <p
      className={`live ${status}`}
      role="status"
      title={
        status === "live"
          ? "Updates within about a second when Claude Code writes its logs."
          : undefined
      }
    >
      <span className="dot" aria-hidden="true" />
      {STATUS[status]}
      {status === "live" && running !== null && ` · ${running.length} running`}
    </p>
  );
}

const Logo = () => (
  <Link to="/" className="logo">
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1 10h3l2.5-6 3 9 2-5H15" />
    </svg>
    TraceDeck
  </Link>
);

interface TopBarProps {
  readonly filter: Filter;
  readonly setFilter: (filter: Filter) => void;
  readonly projects: readonly ProjectUse[];
  readonly search: string;
  readonly setSearch: (search: string) => void;
  readonly searchField: RefObject<HTMLInputElement | null>;
  readonly plan: string | null;
  readonly menuOpen: boolean;
  readonly toggleMenu: () => void;
}

export function TopBar(props: TopBarProps) {
  const { filter, setFilter, projects, search, setSearch, searchField } = props;
  const { plan, menuOpen, toggleMenu } = props;
  const names = useNames();
  const sorted = projects.map(({ project }) => project).sort();
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = bar.current;
    if (!box) return;
    // The sidebar stays just below this bar, which grows when its controls wrap.
    const observer = new ResizeObserver(() => {
      document.documentElement.style.setProperty(
        "--top-bar",
        `${box.offsetHeight}px`,
      );
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <header className="top-bar" ref={bar}>
      <button
        type="button"
        className="menu-button"
        aria-expanded={menuOpen}
        aria-controls="nav"
        onClick={toggleMenu}
      >
        Menu
      </button>
      <Logo />
      <select
        aria-label="Project"
        // Positions, because real names must not be in the page while they are hidden.
        value={filter.project === null ? -1 : sorted.indexOf(filter.project)}
        onChange={(event) => {
          const project = sorted[Number(event.target.value)] ?? null;
          setFilter({ ...filter, project });
        }}
      >
        <option value={-1}>All projects</option>
        {sorted.map((project, index) => (
          <option key={index} value={index}>
            {names.project(project)}
          </option>
        ))}
      </select>
      <div className="segments" role="group" aria-label="Date range">
        {RANGES.map(([range, label]) => (
          <button
            key={range}
            type="button"
            aria-pressed={filter.range === range}
            onClick={() => {
              setFilter({ ...filter, range });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        className="search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          navigate("/sessions");
        }}
      >
        <input
          ref={searchField}
          type="search"
          aria-label="Search sessions"
          placeholder="Search sessions"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            // The sessions page filters as you type, so typing anywhere goes there.
            if (event.target.value !== "" && location.pathname !== "/sessions")
              navigate("/sessions");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") event.currentTarget.blur();
          }}
        />
        <kbd aria-hidden="true">/</kbd>
      </form>
      <LiveIndicator />
      <button
        type="button"
        className="toggle"
        aria-pressed={names.hidden}
        title={HIDE_NAMES_HELP}
        onClick={names.toggle}
      >
        Hide names
      </button>
      <Link to="/limits" className="chip">
        {plan === null ? (
          "Choose plan"
        ) : (
          <>
            <span className="sr-only">Plan: </span>
            {planName(plan)}
          </>
        )}
      </Link>
    </header>
  );
}
