import { usageOf, wasteSignals } from "@tracedeck/core";
import { compact, count, duration, table, timeFormat, usd } from "./format.js";
import {
  COVERAGE,
  heading,
  iso,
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
  const rows = recent
    .map((session) => ({ session, usage: usageOf(session.calls) }))
    .sort((a, b) => b.session.startedAt - a.session.startedAt);
  const cells = rows.map(({ session, usage }) => [
    session.project,
    time(session.startedAt),
    duration(session.activeMs),
    count(session.prompts.length),
    count(session.toolCalls),
    count(session.errors.length),
    compact(session.peakContextTokens),
    compact(session.tokens.output),
    usd(usage.valueUsd),
  ]);
  return {
    lines: [
      ...heading(input),
      "",
      ...(rows.length > 0
        ? table([COLUMNS, ...cells])
        : ["No sessions in this period."]),
      "",
      `Value = ${valueLabel(plan)}.`,
      ...valueNotes(usageOf(recent.flatMap((session) => session.calls))),
    ],
    json: {
      coverage: COVERAGE,
      plan,
      sessions: rows.map(({ session, usage }) => ({
        id: session.id,
        project: session.project,
        repoRoot: session.repoRoot,
        cwd: session.cwd,
        startedAt: iso(session.startedAt),
        endedAt: iso(session.endedAt),
        activeMs: session.activeMs,
        models: session.models,
        prompts: session.prompts.map(({ at, words }) => ({
          at: iso(at),
          words,
        })),
        toolCalls: session.toolCalls,
        filesTouched: session.filesTouched,
        errors: session.errors.map(({ at, tool }) => ({ at: iso(at), tool })),
        tokens: session.tokens,
        peakContextTokens: session.peakContextTokens,
        valueUsd: usage.valueUsd,
        waste: wasteSignals(session),
      })),
    },
  };
}
