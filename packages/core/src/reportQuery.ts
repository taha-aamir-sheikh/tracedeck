import { limitEvents, type LimitEvent } from "./limits.js";
import { sessionsSince, type Session } from "./sessions.js";
import { fiveHourWindows, type UsageWindow } from "./windows.js";

export interface ReportFilter {
  readonly days: number;
  /** Keeps projects whose name contains this text. */
  readonly project: string | null;
  readonly plan: string;
  readonly now: number;
  readonly timeZone: string;
}

export interface ReportQuery {
  readonly plan: string;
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

export const COVERAGE = "This PC's Claude Code usage only";

const DAY = 86_400_000;

export const iso = (at: number): string => new Date(at).toISOString();

export function reportQuery(
  everything: readonly Session[],
  { days, project, plan, now, timeZone }: ReportFilter,
): ReportQuery {
  const wanted = project?.toLowerCase() ?? "";
  const selected = everything.filter((session) =>
    session.project.toLowerCase().includes(wanted),
  );
  const since = now - days * DAY;
  const recent = sessionsSince(selected, since);
  return { plan, everything, selected, recent, since, now, timeZone };
}

export const accountWindows = ({ everything }: ReportQuery): UsageWindow[] =>
  fiveHourWindows(
    everything.flatMap((session) => session.calls),
    everything.flatMap((session) => session.limits),
  );

export interface LimitReached extends Omit<LimitEvent, "at" | "resetsAt"> {
  readonly at: string;
  readonly resetsAt: string | null;
}

export const limitsData = ({
  everything,
  since,
}: ReportQuery): LimitReached[] =>
  limitEvents(
    everything.flatMap((session) => session.limits),
    everything.flatMap((session) => session.calls),
  )
    .filter((event) => event.at >= since)
    .map((event) => ({
      ...event,
      at: iso(event.at),
      resetsAt: event.resetsAt === null ? null : iso(event.resetsAt),
    }));
