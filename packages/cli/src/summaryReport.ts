import {
  limitEvents,
  pluginsUsed,
  PRICING,
  promptsByHour,
  usageBetween,
  usageOf,
  wasteSignals,
  weeklyPace,
  type LimitEvent,
  type PluginUse,
  type Session,
  type Usage,
  type WasteSignal,
  type WeeklyPace,
} from "@tracedeck/core";
import { compact, count, duration, table, timeFormat, usd } from "./format.js";
import {
  accountWindows,
  COVERAGE,
  heading,
  iso,
  valueLabel,
  valueNotes,
  type Report,
  type ReportInput,
} from "./report.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHADES = " .:+#";
const TOP_PROJECTS = 5;
const RECENT_LIMITS = 5;

interface ProjectUse {
  readonly project: string;
  readonly sessions: number;
  readonly usage: Usage;
}

const section = (title: string, lines: readonly string[]): string[] => [
  "",
  title,
  ...lines,
];
const indent = (lines: readonly string[]): string[] =>
  lines.map((line) => `  ${line}`);

const sum = (
  sessions: readonly Session[],
  pick: (session: Session) => number,
): number => sessions.reduce((total, session) => total + pick(session), 0);

function projectUse(sessions: readonly Session[]): ProjectUse[] {
  return [...new Set(sessions.map((session) => session.project))]
    .map((project) => {
      const own = sessions.filter((session) => session.project === project);
      return {
        project,
        sessions: own.length,
        usage: usageOf(own.flatMap((session) => session.calls)),
      };
    })
    .sort((a, b) => b.usage.valueUsd - a.usage.valueUsd);
}

function projectLines(projects: readonly ProjectUse[]): string[] {
  const rows = projects
    .slice(0, TOP_PROJECTS)
    .map(({ project, sessions, usage }) => [
      project,
      count(sessions),
      compact(usage.tokens.output),
      usd(usage.valueUsd),
    ]);
  return table([["Project", "Sessions", "Output", "Value"], ...rows]);
}

function weekLine({ thisWeekUsd, averageByNowUsd, pace }: WeeklyPace): string {
  const compared =
    averageByNowUsd === null || pace === null
      ? "not enough history for an average yet"
      : `${pace.toFixed(1)}x your average of ${usd(averageByNowUsd)} by this point`;
  return `This week since Monday: ${usd(thisWeekUsd)}, ${compared}`;
}

function limitLines(
  events: readonly LimitEvent[],
  time: (at: number) => string,
): string[] {
  if (events.length === 0) return indent(["None"]);
  const rows = events
    .slice(-RECENT_LIMITS)
    .map(({ at, type, usage }) => [
      time(at),
      type,
      usage ? compact(usage.tokens.output) : "unknown",
      usage ? usd(usage.valueUsd) : "unknown",
    ]);
  const more =
    events.length > RECENT_LIMITS
      ? indent([
          `Last ${RECENT_LIMITS} of ${events.length}. Use --json to see all.`,
        ])
      : [];
  return [...table([["When", "Limit", "Output", "Value"], ...rows]), ...more];
}

function heatmap(hours: readonly (readonly number[])[]): string[] {
  const peak = Math.max(1, ...hours.flat());
  const shade = (prompts: number): string =>
    SHADES.charAt(Math.ceil((prompts / peak) * (SHADES.length - 1)));
  const days = hours.map(
    (day, index) => `${WEEKDAYS[index] ?? ""}  ${day.map(shade).join("")}`,
  );
  return indent(["     0     6     12    18", ...days]).map((line) =>
    line.trimEnd(),
  );
}

function sessionsWith(
  sessions: readonly Session[],
  kind: WasteSignal["kind"],
): number {
  return sessions.filter((session) =>
    wasteSignals(session).some((signal) => signal.kind === kind),
  ).length;
}

function pluginLines(plugins: readonly PluginUse[]): string[] {
  if (plugins.length === 0) return [];
  const rows = plugins.map(({ name, replies }) => [name, count(replies)]);
  return section(
    "Plugins seen in logs",
    table([["Plugin", "Replies"], ...rows]),
  );
}

export function summaryReport(input: ReportInput): Report {
  const { everything, selected, recent, since, now, plan, timeZone } = input;
  const time = timeFormat(timeZone);
  const calls = recent.flatMap((session) => session.calls);
  const selectedCalls = selected.flatMap((session) => session.calls);
  const totals = {
    sessions: recent.length,
    activeMs: sum(recent, (session) => session.activeMs),
    prompts: sum(recent, (session) => session.prompts.length),
    toolCalls: sum(recent, (session) => session.toolCalls),
    errors: sum(recent, (session) => session.errors.length),
    usage: usageOf(calls),
  };
  const { tokens, valueUsd } = totals.usage;
  const projects = projectUse(recent);
  const open = accountWindows(input).find(
    ({ start, end }) => start <= now && now < end,
  );
  const openUsage = open
    ? usageBetween(selectedCalls, open.start, open.end)
    : null;
  const week = weeklyPace(selectedCalls, now, timeZone);
  const limits = limitEvents(
    everything.flatMap((session) => session.limits),
    everything.flatMap((session) => session.calls),
  ).filter((event) => event.at >= since);
  const hours = promptsByHour(
    recent.flatMap((session) => session.prompts),
    timeZone,
  );
  const waste = {
    highContext: sessionsWith(recent, "high-context"),
    repeatedFailures: sessionsWith(recent, "repeated-failure"),
    longSessions: sessionsWith(recent, "long-session"),
  };
  const plugins = pluginsUsed(calls);

  return {
    lines: [
      ...heading(input),
      ...section(
        "Totals",
        table([
          ["Sessions", count(totals.sessions)],
          ["Active time", duration(totals.activeMs)],
          ["Prompts", count(totals.prompts)],
          ["Tool calls", count(totals.toolCalls)],
          ["Errors", count(totals.errors)],
          ["Input tokens", compact(tokens.input)],
          ["Output tokens", compact(tokens.output)],
          ["Cache write tokens", compact(tokens.cacheWrite)],
          ["Cache read tokens", compact(tokens.cacheRead)],
          [valueLabel(plan), usd(valueUsd)],
        ]),
      ),
      ...indent(valueNotes(totals.usage)),
      ...section("Top projects", projectLines(projects)),
      ...section(
        "Now",
        indent([
          open && openUsage
            ? `5-hour window: ${usd(openUsage.valueUsd)}, resets ${time(open.end)} (${open.source})`
            : "5-hour window: none open",
          weekLine(week),
        ]),
      ),
      ...section(
        "Limits reached (all projects, usage up to that moment)",
        limitLines(limits, time),
      ),
      ...section("Prompts by weekday and hour", heatmap(hours)),
      ...section(
        "Waste signals",
        table([
          ["Sessions over 75% context", count(waste.highContext)],
          [
            "Sessions with a tool failing 3+ times in a row",
            count(waste.repeatedFailures),
          ],
          ["Sessions over 4 active hours", count(waste.longSessions)],
        ]),
      ),
      ...pluginLines(plugins),
    ],
    json: {
      coverage: COVERAGE,
      plan,
      since: iso(since),
      totals,
      pricing: { source: PRICING.source, checkedOn: PRICING.checkedOn },
      projects,
      fiveHourWindow: open
        ? {
            ...open,
            start: iso(open.start),
            end: iso(open.end),
            usage: openUsage,
          }
        : null,
      week,
      limits: limits.map((event) => ({
        ...event,
        at: iso(event.at),
        resetsAt: event.resetsAt === null ? null : iso(event.resetsAt),
      })),
      promptsByWeekdayAndHour: hours,
      waste,
      plugins,
    },
  };
}
