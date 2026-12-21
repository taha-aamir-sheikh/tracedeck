import {
  COVERAGE,
  plainLine,
  PRICING,
  type ReportQuery,
  type Usage,
} from "@tracedeck/core";
import type { Plan } from "@tracedeck/server";
import type { ReportOptions } from "./args.js";
import { count } from "./format.js";

export interface ReportInput extends ReportQuery {
  readonly options: ReportOptions;
  readonly plan: Plan | null;
}

export interface Report {
  readonly lines: readonly string[];
  readonly json: unknown;
}

export function heading({ options, plan }: ReportInput): string[] {
  const { command, days, project } = options;
  const scope =
    project === null ? "all projects" : `projects matching "${project}"`;
  return [
    plainLine(
      `TraceDeck ${command} | last ${days} days | ${scope} | plan: ${plan ?? "not chosen"}`,
    ),
    COVERAGE,
  ];
}

export const valueLabel = (plan: Plan | null): string =>
  plan === "api" ? "Estimated cost" : "Value at API prices";

export function valueNotes({ unpricedCalls }: Usage): string[] {
  const notes = [
    `Values use Anthropic API list prices checked on ${PRICING.checkedOn}. Not a charge: your plan price does not change.`,
  ];
  if (unpricedCalls > 0) {
    notes.push(
      `${count(unpricedCalls)} replies use a model with no known price and count as $0.`,
    );
  }
  return notes;
}
