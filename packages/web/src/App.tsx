import type { PlanLimits, ProjectUse, SummaryData } from "@tracedeck/core";
import type { SecretReport } from "@tracedeck/server";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiPath, useApi, type Filter, type Loadable } from "./api.js";
import { useSettings, type Settings } from "./config.js";
import { AlertBanner } from "./limits/AlertBanner.js";
import { activeAlerts, useNotifications } from "./limits/alerts.js";
import { LimitsPage } from "./limits/LimitsPage.js";
import { LiveProvider, useLive } from "./live.js";
import { NamesProvider } from "./names.js";
import { Overview } from "./overview/Overview.js";
import { Link, usePath } from "./router.js";
import { ReplayPage } from "./replay/ReplayPage.js";
import { SessionsPage } from "./sessions/SessionsPage.js";
import { needAttention, ShieldPage } from "./shield/ShieldPage.js";
import { Footer } from "./shell/Footer.js";
import { Nav } from "./shell/Nav.js";
import { ShortcutsDialog } from "./shell/ShortcutsDialog.js";
import { StoppedBanner } from "./shell/StoppedBanner.js";
import { TopBar } from "./shell/TopBar.js";
import { useShortcuts } from "./shell/useShortcuts.js";
import { Empty } from "./ui.js";

const ALL_PROJECTS = "/api/projects?days=3650";
/** Alerts and learned limits are about the whole account, whatever is chosen above. */
const LIMITS = "/api/limits?days=14";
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
  readonly limits: Loadable<PlanLimits>;
  readonly secrets: Loadable<readonly SecretReport[]>;
  readonly settings: Settings;
}

function Page(props: PageProps) {
  const { path, filter, search, clearSearch, summary } = props;
  if (path === "/")
    return (
      <Overview filter={filter} summary={summary} settings={props.settings} />
    );
  if (path === "/sessions")
    return (
      <SessionsPage filter={filter} search={search} clearSearch={clearSearch} />
    );
  if (path === "/limits")
    return (
      <LimitsPage
        limits={props.limits}
        summary={summary}
        range={filter.range}
        project={filter.project}
        settings={props.settings}
      />
    );
  if (path === "/shield")
    return (
      <ShieldPage
        secrets={props.secrets}
        csrf={props.settings.config?.csrf ?? null}
      />
    );
  const id = /^\/sessions\/([^/]+)$/.exec(path)?.[1];
  return id === undefined ? (
    <>
      <h1>Page not found</h1>
      <Empty>
        There is no page here. <Link to="/">Go to the overview</Link>
      </Empty>
    </>
  ) : (
    <ReplayPage
      key={id}
      id={decodeURIComponent(id)}
      period={
        summary.data && { since: summary.data.since, range: filter.range }
      }
    />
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
  const limits = useApi<PlanLimits>(LIMITS);
  const secrets = useApi<readonly SecretReport[]>(
    `/api/secrets${filter.project === null ? "" : `?${new URLSearchParams({ project: filter.project }).toString()}`}`,
  );
  const settings = useSettings();
  const { running, status } = useLive();
  const alertSettings = settings.config?.alerts;
  const alerts = useMemo(
    () =>
      limits.data && alertSettings
        ? activeAlerts(limits.data, alertSettings)
        : [],
    [limits.data, alertSettings],
  );
  useNotifications(alerts, alertSettings?.notify === true);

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
        secrets={secrets.data ? needAttention(secrets.data) : null}
        onFollow={() => {
          setMenuOpen(false);
        }}
      />
      <main
        id="main"
        ref={main}
        tabIndex={-1}
        className={status === "stopped" ? "stale" : undefined}
      >
        {import.meta.env.DEMO && (
          <p className="demo-banner">
            <strong>Demo data.</strong> Made-up projects, sessions and secrets.
            To see your own, run <code>npx tracedeck</code>.
          </p>
        )}
        <StoppedBanner />
        <AlertBanner alerts={alerts} />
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
            limits={limits}
            secrets={secrets}
            settings={settings}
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
