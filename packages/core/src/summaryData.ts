import { pluginsUsed, type PluginUse } from "./plugins.js";
import { PRICING, usageBetween, usageOf, type Usage } from "./pricing.js";
import {
  accountWindows,
  COVERAGE,
  iso,
  limitsData,
  type LimitReached,
  type ReportQuery,
} from "./reportQuery.js";
import { promptsByHour } from "./rhythm.js";
import type { Session } from "./sessions.js";
import { wasteSignals, type WasteSignal } from "./waste.js";
import { weeklyPace, type WeeklyPace } from "./weekly.js";
import type { UsageWindow } from "./windows.js";

export interface ProjectUse {
  readonly project: string;
  readonly sessions: number;
  readonly usage: Usage;
}

interface OpenWindow extends Omit<UsageWindow, "start" | "end"> {
  readonly start: string;
  readonly end: string;
  readonly usage: Usage;
}

export interface SummaryData {
  readonly coverage: string;
  readonly plan: string;
  readonly since: string;
  readonly totals: {
    readonly sessions: number;
    readonly activeMs: number;
    readonly prompts: number;
    readonly toolCalls: number;
    readonly errors: number;
    readonly usage: Usage;
  };
  readonly pricing: { readonly source: string; readonly checkedOn: string };
  readonly projects: readonly ProjectUse[];
  readonly fiveHourWindow: OpenWindow | null;
  readonly week: WeeklyPace;
  readonly limits: readonly LimitReached[];
  readonly promptsByWeekdayAndHour: readonly (readonly number[])[];
  readonly waste: {
    readonly highContext: number;
    readonly repeatedFailures: number;
    readonly longSessions: number;
  };
  readonly plugins: readonly PluginUse[];
}

const sum = (
  sessions: readonly Session[],
  pick: (session: Session) => number,
): number => sessions.reduce((total, session) => total + pick(session), 0);

const sessionsWith = (
  sessions: readonly Session[],
  kind: WasteSignal["kind"],
): number =>
  sessions.filter((session) =>
    wasteSignals(session).some((signal) => signal.kind === kind),
  ).length;

/** Usage per project in the chosen days, most valuable first. */
export function projectsData({ recent }: ReportQuery): ProjectUse[] {
  return [...new Set(recent.map((session) => session.project))]
    .map((project) => {
      const own = recent.filter((session) => session.project === project);
      return {
        project,
        sessions: own.length,
        usage: usageOf(own.flatMap((session) => session.calls)),
      };
    })
    .sort((a, b) => b.usage.valueUsd - a.usage.valueUsd);
}

export function summaryData(query: ReportQuery): SummaryData {
  const { selected, recent, since, now, plan, timeZone } = query;
  const calls = recent.flatMap((session) => session.calls);
  const selectedCalls = selected.flatMap((session) => session.calls);
  const open = accountWindows(query).find(
    ({ start, end }) => start <= now && now < end,
  );
  return {
    coverage: COVERAGE,
    plan,
    since: iso(since),
    totals: {
      sessions: recent.length,
      activeMs: sum(recent, (session) => session.activeMs),
      prompts: sum(recent, (session) => session.prompts.length),
      toolCalls: sum(recent, (session) => session.toolCalls),
      errors: sum(recent, (session) => session.errors.length),
      usage: usageOf(calls),
    },
    pricing: { source: PRICING.source, checkedOn: PRICING.checkedOn },
    projects: projectsData(query),
    fiveHourWindow: open
      ? {
          ...open,
          start: iso(open.start),
          end: iso(open.end),
          usage: usageBetween(selectedCalls, open.start, open.end),
        }
      : null,
    week: weeklyPace(selectedCalls, now, timeZone),
    limits: limitsData(query),
    promptsByWeekdayAndHour: promptsByHour(
      recent.flatMap((session) => session.prompts),
      timeZone,
    ),
    waste: {
      highContext: sessionsWith(recent, "high-context"),
      repeatedFailures: sessionsWith(recent, "repeated-failure"),
      longSessions: sessionsWith(recent, "long-session"),
    },
    plugins: pluginsUsed(calls),
  };
}
