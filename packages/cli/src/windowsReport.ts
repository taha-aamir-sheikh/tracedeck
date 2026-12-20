import { usageBetween, usageOf } from "@tracedeck/core";
import { compact, count, table, timeFormat, usd } from "./format.js";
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

const COLUMNS = [
  "Start",
  "End",
  "Replies",
  "Output",
  "Value",
  "Limit",
  "Times",
];

export function windowsReport(input: ReportInput): Report {
  const { selected, everything, since, plan, timeZone } = input;
  const time = timeFormat(timeZone);
  const calls = selected.flatMap((session) => session.calls);
  const limits = everything.flatMap((session) => session.limits);
  const rows = accountWindows(input)
    .filter((window) => window.end > since)
    .map((window) => ({
      ...window,
      usage: usageBetween(calls, window.start, window.end),
      limitReached: limits.some(
        (hit) => hit.type === "five_hour" && hit.resetsAt === window.end,
      ),
    }))
    .filter((window) => window.usage.calls > 0)
    .reverse();
  const cells = rows.map((window) => [
    time(window.start),
    time(window.end),
    count(window.usage.calls),
    compact(window.usage.tokens.output),
    usd(window.usage.valueUsd),
    window.limitReached ? "reached" : "-",
    window.source,
  ]);
  return {
    lines: [
      ...heading(input),
      "",
      ...(rows.length > 0
        ? table([COLUMNS, ...cells])
        : ["No usage in this period."]),
      "",
      "Times: logged = from a reset time in the logs, estimated = from the first reply.",
      `Value = ${valueLabel(plan)}.`,
      ...valueNotes(usageOf(calls.filter((call) => call.at >= since))),
    ],
    json: {
      coverage: COVERAGE,
      plan,
      windows: rows.map((row) => ({
        ...row,
        start: iso(row.start),
        end: iso(row.end),
      })),
    },
  };
}
