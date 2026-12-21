import { windowForecast, type WindowForecast } from "./forecast.js";
import { pluginsUsed, type PluginUse } from "./plugins.js";
import {
  callValue,
  PRICING,
  usageBetween,
  usageOf,
  type Usage,
} from "./pricing.js";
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
import type { Call } from "./summary.js";
import { wasteSignals, type WasteSignal } from "./waste.js";
import { weeklyPace, type WeeklyPace } from "./weekly.js";
import type { UsageWindow } from "./windows.js";

export interface ProjectUse {
  readonly project: string;
  /** Where the project is on this computer. */
  readonly folder: string | null;
  readonly sessions: number;
  readonly activeMs: number;
  readonly lastActiveAt: string;
  readonly usage: Usage;
}

interface OpenWindow extends Omit<UsageWindow, "start" | "end"> {
  readonly start: string;
  readonly end: string;
  /** Usage of the chosen project. */
  readonly usage: Usage;
  readonly forecast: Omit<
    WindowForecast,
    "limitReachedAt" | "projectedLimitAt"
  > & {
    readonly limitReachedAt: string | null;
    readonly projectedLimitAt: string | null;
  };
}

export interface SummaryData {
  readonly coverage: string;
  readonly plan: string | null;
  readonly now: string;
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
  /** Value in equal parts of time from `since` to `now`. */
  readonly valueOverTime: readonly number[];
  /** The plan's price per month, or null when paying per use. */
  readonly planPriceUsd: number | null;
  /** Value compared with the plan's price for the same number of days. */
  readonly planMultiple: number | null;
  /** Secrets hidden in log text, by type. */
  readonly secrets: readonly {
    readonly type: string;
    readonly count: number;
  }[];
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

const DAY = 86_400_000;
const DAYS_PER_MONTH = 30;
const CHART_PARTS = 30;

const isoOrNull = (at: number | null): string | null =>
  at === null ? null : iso(at);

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

function valueOverTime(
  calls: readonly Call[],
  since: number,
  now: number,
): number[] {
  const parts = Array.from({ length: CHART_PARTS }, () => 0);
  for (const call of calls) {
    const part = Math.floor(((call.at - since) / (now - since)) * CHART_PARTS);
    const index = Math.min(Math.max(part, 0), CHART_PARTS - 1);
    parts[index] = (parts[index] ?? 0) + (callValue(call) ?? 0);
  }
  return parts;
}

function hiddenSecrets(
  sessions: readonly Session[],
): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { type, count } of sessions.flatMap(({ secrets }) => secrets))
    counts.set(type, (counts.get(type) ?? 0) + count);
  return [...counts]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);
}

/** Usage per project in the chosen days, most valuable first. */
export function projectsData({ recent }: ReportQuery): ProjectUse[] {
  return [...new Set(recent.map((session) => session.project))]
    .map((project) => {
      const own = recent.filter((session) => session.project === project);
      return {
        project,
        folder: own[0]?.repoRoot ?? own[0]?.cwd ?? null,
        sessions: own.length,
        activeMs: sum(own, (session) => session.activeMs),
        lastActiveAt: iso(Math.max(...own.map((session) => session.endedAt))),
        usage: usageOf(own.flatMap((session) => session.calls)),
      };
    })
    .sort((a, b) => b.usage.valueUsd - a.usage.valueUsd);
}

export function summaryData(query: ReportQuery): SummaryData {
  const { everything, selected, recent, since, now, plan, timeZone } = query;
  const calls = recent.flatMap((session) => session.calls);
  const selectedCalls = selected.flatMap((session) => session.calls);
  const open = accountWindows(query).find(
    ({ start, end }) => start <= now && now < end,
  );
  const forecast = open
    ? windowForecast(
        open,
        everything.flatMap((session) => session.calls),
        everything.flatMap((session) => session.limits),
        plan,
        now,
      )
    : null;
  const usage = usageOf(calls);
  const planPriceUsd = PRICING.plans[plan ?? ""] ?? null;
  const days = Math.max(1, (now - since) / DAY);
  return {
    coverage: COVERAGE,
    plan,
    now: iso(now),
    since: iso(since),
    totals: {
      sessions: recent.length,
      activeMs: sum(recent, (session) => session.activeMs),
      prompts: sum(recent, (session) => session.prompts.length),
      toolCalls: sum(recent, (session) => session.toolCalls),
      errors: sum(recent, (session) => session.errors.length),
      usage,
    },
    valueOverTime: valueOverTime(calls, since, now),
    planPriceUsd,
    planMultiple:
      planPriceUsd === null
        ? null
        : usage.valueUsd / ((planPriceUsd * days) / DAYS_PER_MONTH),
    secrets: hiddenSecrets(recent),
    pricing: { source: PRICING.source, checkedOn: PRICING.checkedOn },
    projects: projectsData(query),
    fiveHourWindow:
      open && forecast
        ? {
            ...open,
            start: iso(open.start),
            end: iso(open.end),
            usage: usageBetween(selectedCalls, open.start, open.end),
            forecast: {
              ...forecast,
              limitReachedAt: isoOrNull(forecast.limitReachedAt),
              projectedLimitAt: isoOrNull(forecast.projectedLimitAt),
            },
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
