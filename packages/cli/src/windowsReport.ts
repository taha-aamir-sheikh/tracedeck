import { usageOf, windowsData } from "@tracedeck/core";
import { compact, count, table, timeFormat, usd } from "./format.js";
import {
  heading,
  valueLabel,
  valueNotes,
  type Report,
  type ReportInput,
} from "./report.js";

const columns = (value: string): string[] => [
  "Start",
  "End",
  "Replies",
  "Output",
  value,
  "Limit",
  "Times",
];

export function windowsReport(input: ReportInput): Report {
  const { recent, plan, timeZone } = input;
  const time = timeFormat(timeZone);
  const data = windowsData(input);
  const rows = data.windows.map((window) => [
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
        ? table([columns(valueLabel(plan)), ...rows])
        : ["No usage in this period."]),
      "",
      "Times: logged = from a reset time in the logs, estimated = from the first reply.",
      ...valueNotes(usageOf(recent.flatMap((session) => session.calls))),
    ],
    json: data,
  };
}
