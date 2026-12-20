import { sessionsData, usageOf } from "@tracedeck/core";
import { compact, count, duration, table, timeFormat, usd } from "./format.js";
import {
  heading,
  valueLabel,
  valueNotes,
  type Report,
  type ReportInput,
} from "./report.js";

const COLUMNS = [
  "Project",
  "Started",
  "Active",
  "Prompts",
  "Tools",
  "Errors",
  "Peak context",
  "Output",
  "Value",
];

export function sessionsReport(input: ReportInput): Report {
  const { recent, plan, timeZone } = input;
  const time = timeFormat(timeZone);
  const data = sessionsData(input);
  const rows = data.sessions.map((session) => [
    session.project,
    time(session.startedAt),
    duration(session.activeMs),
    count(session.prompts.length),
    count(session.toolCalls),
    count(session.errors.length),
    compact(session.peakContextTokens),
    compact(session.tokens.output),
    usd(session.valueUsd),
  ]);
  return {
    lines: [
      ...heading(input),
      "",
      ...(rows.length > 0
        ? table([COLUMNS, ...rows])
        : ["No sessions in this period."]),
      "",
      `Value = ${valueLabel(plan)}.`,
      ...valueNotes(usageOf(recent.flatMap((session) => session.calls))),
    ],
    json: data,
  };
}
