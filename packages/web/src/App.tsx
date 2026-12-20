import type { ProjectUse, SummaryData } from "@tracedeck/core";
import { useEffect, useRef, useState } from "react";
import { apiPath, useApi, type Filter, type Loadable } from "./api.js";
import { LimitsPage } from "./LimitsPage.js";
import { LiveProvider, useLive } from "./live.js";
import { NamesProvider } from "./names.js";
import { Overview } from "./overview/Overview.js";
import { Link, usePath } from "./router.js";
import { SessionPage } from "./sessions/SessionPage.js";
import { SessionsPage } from "./sessions/SessionsPage.js";
import { ShieldPage } from "./ShieldPage.js";
import { Footer } from "./shell/Footer.js";
import { Nav } from "./shell/Nav.js";
import { ShortcutsDialog } from "./shell/ShortcutsDialog.js";
import { TopBar } from "./shell/TopBar.js";
import { useShortcuts } from "./shell/useShortcuts.js";
import { Empty } from "./ui.js";

const ALL_PROJECTS = "/api/projects?days=3650";
const NO_PROJECTS: readonly ProjectUse[] = [];

const TITLES: Readonly<Record<string, string>> = {
  "/": "Overview",
  "/sessions": "Sessions",
  "/limits": "Plan and limits",
  "/shield": "Secret Shield",
};

interface PageProps {
  readonly path: string;
  readonly filter: Filter;
  readonly search: string;
  readonly clearSearch: () => void;
  readonly summary: Loadable<SummaryData>;
}

function Page({ path, filter, search, clearSearch, summary }: PageProps) {
  if (path === "/") return <Overview filter={filter} summary={summary} />;
  if (path === "/sessions")
    return (
      <SessionsPage filter={filter} search={search} clearSearch={clearSearch} />
    );
  if (path === "/limits") return <LimitsPage summary={summary} />;
  if (path === "/shield")
    return <ShieldPage summary={summary} filter={filter} />;
  const id = /^\/sessions\/([^/]+)$/.exec(path)?.[1];
  return id === undefined ? (
    <Empty>
      There is no page here. <Link to="/">Go to the overview</Link>
    </Empty>
  ) : (
    <SessionPage id={decodeURIComponent(id)} />
  );
}

interface ShellProps {
  readonly filter: Filter;
  readonly setFilter: (filter: Filter) => void;
  readonly projects: readonly ProjectUse[] | null;
}

function Shell({ filter, setFilter, projects }: ShellProps) {
  const path = usePath();
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const searchField = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const shownPath = useRef(path);
  const summary = useApi<SummaryData>(apiPath("summary", filter));
  const { running } = useLive();

  const openHelp = (): void => {
    setHelpOpen(true);
  };
  useShortcuts(searchField, openHelp);

  useEffect(() => {
    document.title = `${TITLES[path] ?? "Session"} · TraceDeck`;
    if (path === shownPath.current) return;
    shownPath.current = path;
    // Keyboards and screen readers continue from the new page.
    if (document.activeElement !== searchField.current) main.current?.focus();
  }, [path]);

  const isEmpty = projects?.length === 0 && !running?.length;
  return (
    <div className="app">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar
        filter={filter}
        setFilter={setFilter}
        projects={projects ?? NO_PROJECTS}
        search={search}
        setSearch={setSearch}
        searchField={searchField}
        plan={summary.data?.plan ?? null}
        menuOpen={menuOpen}
        toggleMenu={() => {
          setMenuOpen(!menuOpen);
        }}
      />
      <Nav
        path={path}
        open={menuOpen}
        secrets={summary.data?.secrets ?? null}
        onFollow={() => {
          setMenuOpen(false);
        }}
      />
      <main id="main" ref={main} tabIndex={-1}>
        {isEmpty ? (
          <Empty>No Claude Code sessions found in ~/.claude yet</Empty>
        ) : (
          <Page
            path={path}
            filter={filter}
            search={search}
            clearSearch={() => {
              setSearch("");
            }}
            summary={summary}
          />
        )}
      </main>
      <Footer openHelp={openHelp} />
      <ShortcutsDialog
        open={helpOpen}
        onClose={() => {
          setHelpOpen(false);
        }}
      />
    </div>
  );
}

function Dashboard() {
  const [filter, setFilter] = useState<Filter>({ range: "30", project: null });
  const projects = useApi<readonly ProjectUse[]>(ALL_PROJECTS);
  return (
    <NamesProvider places={projects.data ?? NO_PROJECTS}>
      <Shell filter={filter} setFilter={setFilter} projects={projects.data} />
    </NamesProvider>
  );
}

export const App = () => (
  <LiveProvider>
    <Dashboard />
  </LiveProvider>
);
