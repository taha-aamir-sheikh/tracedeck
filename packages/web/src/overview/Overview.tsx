import type { SummaryData } from "@tracedeck/core";
import type { SessionList } from "@tracedeck/server";
import { apiPath, useApi, type Filter, type Loadable } from "../api.js";
import type { Settings } from "../config.js";
import { PlanChoice } from "../limits/LimitsPage.js";
import { clock, clockWithSeconds, percent } from "../format.js";
import { useLive } from "../live.js";
import { ProjectsPanel } from "./ProjectsPanel.js";
import { RunningPanel } from "./RunningPanel.js";
import { ValuePanel } from "./ValuePanel.js";
import { WeekPanel } from "./WeekPanel.js";
import { WindowPanel } from "./WindowPanel.js";
import { WorthPanel } from "./WorthPanel.js";

function StatusLine({ summary }: { readonly summary: SummaryData }) {
  const { running, updatedAt } = useLive();
  const open = summary.fiveHourWindow;
  const limit = open?.forecast.usualLimitUsd;
  const parts = [
    open && limit
      ? `≈ ${percent(open.forecast.usage.valueUsd / limit)} of window used`
      : null,
    open ? `resets ${clock(open.end)}` : "no window open",
    `${running?.length ?? 0} running`,
    `updated ${clockWithSeconds(updatedAt ?? summary.now)}`,
  ];
  return <p className="status-line">{parts.filter(Boolean).join(" · ")}</p>;
}

interface OverviewProps {
  readonly filter: Filter;
  readonly summary: Loadable<SummaryData>;
  readonly settings: Settings;
}

export function Overview({ filter, summary, settings }: OverviewProps) {
  const sessions = useApi<SessionList>(apiPath("sessions", filter));
  const { config, save } = settings;
  return (
    <>
      <div className="title-row">
        <h1>Overview</h1>
        {summary.data && <StatusLine summary={summary.data} />}
      </div>
      {config?.plan === null && (
        <section className="panel first-run" aria-label="Your plan">
          <PlanChoice config={config} save={save} />
          <p className="note">
            Claude Code does not log your plan, so TraceDeck asks once. You can
            change it later under Plan and limits.
          </p>
        </section>
      )}
      <div className="panel hero">
        <WindowPanel state={summary} />
        <ValuePanel state={summary} range={filter.range} />
      </div>
      <RunningPanel project={filter.project} />
      <div className="columns">
        <WorthPanel state={sessions} />
        <WeekPanel state={summary} />
      </div>
      <ProjectsPanel state={summary} />
    </>
  );
}
