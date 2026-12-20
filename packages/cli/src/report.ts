import {
  fiveHourWindows,
  PRICING,
  type Session,
  type Usage,
  type UsageWindow,
} from "@tracedeck/core";
import type { Options } from "./args.js";
import type { Plan } from "./config.js";
import { clean, count } from "./format.js";

export interface ReportInput {
  readonly options: Options;
  readonly plan: Plan;
  /** Every session, because windows and limits belong to the whole account. */
  readonly everything: readonly Session[];
  /** Sessions of the chosen project, over all time. */
  readonly selected: readonly Session[];
  /** `selected`, cut to the chosen days. */
  readonly recent: readonly Session[];
  readonly since: number;
  readonly now: number;
  readonly timeZone: string;
}

export interface Report {
  readonly lines: readonly string[];
  readonly json: unknown;
}

export const COVERAGE = "This PC's Claude Code usage only";

export const iso = (at: number): string => new Date(at).toISOString();

export function heading({ options, plan }: ReportInput): string[] {
  const { command, days, project } = options;
  const scope =
    project === null ? "all projects" : `projects matching "${project}"`;
  return [
    clean(
      `TraceDeck ${command} | last ${days} days | ${scope} | plan: ${plan}`,
    ),
    COVERAGE,
  ];
}

export const valueLabel = (plan: Plan): string =>
  plan === "api" ? "API cost" : "API-equivalent value";

export function valueNotes({ unpricedCalls }: Usage): string[] {
  const notes = [
    `Values use Anthropic API list prices checked on ${PRICING.checkedOn}.`,
  ];
  if (unpricedCalls > 0) {
    notes.push(
      `${count(unpricedCalls)} replies use a model with no known price and count as $0.`,
    );
  }
  return notes;
}

export const accountWindows = ({ everything }: ReportInput): UsageWindow[] =>
  fiveHourWindows(
    everything.flatMap((session) => session.calls),
    everything.flatMap((session) => session.limits),
  );
