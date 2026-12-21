import {
  summaryData,
  type LimitReached,
  type PluginUse,
  type ProjectUse,
  type WeeklyPace,
} from "@tracedeck/core";
import { compact, count, duration, table, timeFormat, usd } from "./format.js";
import {
  heading,
  valueLabel,
  valueNotes,
  type Report,
  type ReportInput,
} from "./report.js";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SHADES = " .:+#";
const TOP_PROJECTS = 5;
const RECENT_LIMITS = 5;

const section = (title: string, lines: readonly string[]): string[] => [
  "",
  title,
  ...lines,
];
const indent = (lines: readonly string[]): string[] =>
  lines.map((line) => `  ${line}`);

function projectLines(
  projects: readonly ProjectUse[],
  value: string,
): string[] {
  const rows = projects
    .slice(0, TOP_PROJECTS)
    .map(({ project, sessions, usage }) => [
      project,
      count(sessions),
      compact(usage.tokens.output),
      usd(usage.valueUsd),
    ]);
  return table([["Project", "Sessions", "Output", value], ...rows]);
}

function weekLine({ thisWeekUsd, averageByNowUsd, pace }: WeeklyPace): string {
  const compared =
    averageByNowUsd === null || pace === null
      ? "not enough history for an average yet"
      : `${pace.toFixed(1)}x your average of ${usd(averageByNowUsd)} by this point`;
  return `This week since Monday: ${usd(thisWeekUsd)}, ${compared}`;
}

/** "five_hour" and "seven_day" as logged, in words. */
const limitName = (type: string): string => {
  if (type === "five_hour") return "5-hour";
  return type.startsWith("seven_day")
    ? `weekly${type.slice("seven_day".length).replaceAll("_", " ")}`
    : type;
};

function limitLines(
  events: readonly LimitReached[],
  time: (at: string) => string,
  value: string,
): string[] {
  if (events.length === 0) return indent(["None"]);
  const rows = events
    .slice(-RECENT_LIMITS)
    .map(({ at, type, usage }) => [
      time(at),
      limitName(type),
      usage ? compact(usage.tokens.output) : "unknown",
      usage ? usd(usage.valueUsd) : "unknown",
    ]);
  const more =
    events.length > RECENT_LIMITS
      ? indent([
          `Last ${RECENT_LIMITS} of ${events.length}. Use --json to see all.`,
        ])
      : [];
  return [...table([["When", "Limit", "Output", value], ...rows]), ...more];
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

function pluginLines(plugins: readonly PluginUse[]): string[] {
  if (plugins.length === 0) return [];
  const rows = plugins.map(({ name, replies }) => [name, count(replies)]);
  return section(
    "Plugins seen in logs",
    table([["Plugin", "Replies"], ...rows]),
  );
}

export function summaryReport(input: ReportInput): Report {
  const { plan, timeZone } = input;
  const time = timeFormat(timeZone);
  const data = summaryData(input);
  const { totals, waste, fiveHourWindow: open } = data;
  const { tokens, valueUsd } = totals.usage;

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
      ...section("Top projects", projectLines(data.projects, valueLabel(plan))),
      ...section(
        "Now",
        indent([
          open
            ? `5-hour window: ${usd(open.usage.valueUsd)}, resets ${time(open.end)} (${open.source})`
            : "5-hour window: none open",
          weekLine(data.week),
        ]),
      ),
      ...section(
        "Limits reached (all projects, usage up to that moment)",
        limitLines(data.limits, time, valueLabel(plan)),
      ),
      ...section(
        "Prompts by weekday and hour",
        heatmap(data.promptsByWeekdayAndHour),
      ),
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
      ...pluginLines(data.plugins),
    ],
    json: data,
  };
}
