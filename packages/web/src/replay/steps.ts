import type { ReplayStep } from "@tracedeck/core";
import { activeUntil, type Span } from "@tracedeck/core/spans";
import type { SessionReplay } from "@tracedeck/server";
import { count, dateTime, duration, sessionValue } from "../format.js";
import { sessionTitle, type Names } from "../names.js";

export type StepFilter =
  "all" | "prompt" | "edit" | "error" | { readonly file: string };

/** One line of the timeline: a step, or several reads in a row. Numbers count from 1. */
export interface TimelineRow {
  readonly first: number;
  readonly last: number;
}

export interface ChangedFile {
  readonly file: string;
  readonly added: number;
  readonly removed: number;
}

/** Long sessions first come with only their first steps. */
export const isComplete = ({ steps, totalSteps }: SessionReplay): boolean =>
  steps.length >= totalSteps;

function matches(
  step: ReplayStep,
  steps: readonly ReplayStep[],
  filter: StepFilter,
): boolean {
  if (filter === "all") return true;
  if (typeof filter === "string") return step.kind === filter;
  const failedCall = step.call === null ? undefined : steps[step.call - 1];
  return (step.file ?? failedCall?.file) === filter.file;
}

const isPlainRead = (step: ReplayStep | undefined): boolean =>
  step?.kind === "read" && !step.failed;

export function timelineRows(
  steps: readonly ReplayStep[],
  filter: StepFilter,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const [index, step] of steps.entries()) {
    if (!matches(step, steps, filter)) continue;
    const number = index + 1;
    const before = rows.at(-1);
    if (
      before?.last === index &&
      isPlainRead(step) &&
      isPlainRead(steps[index - 1])
    )
      rows[rows.length - 1] = { first: before.first, last: number };
    else rows.push({ first: number, last: number });
  }
  return rows;
}

export const rowWith = (
  rows: readonly TimelineRow[],
  number: number,
): TimelineRow | undefined =>
  rows.find(({ first, last }) => first <= number && number <= last);

export function changedFiles(steps: readonly ReplayStep[]): ChangedFile[] {
  const files = new Map<string, ChangedFile>();
  for (const { kind, failed, file, diff } of steps) {
    if (kind !== "edit" || failed || file === null) continue;
    const { added, removed } = files.get(file) ?? { added: 0, removed: 0 };
    files.set(file, {
      file,
      added: added + (diff?.added ?? 0),
      removed: removed + (diff?.removed ?? 0),
    });
  }
  return [...files.values()];
}

/** New tokens only. The context that is read again with every reply would hide the rest. */
export const newTokens = ({ tokens }: ReplayStep): number =>
  tokens === null ? 0 : tokens.input + tokens.cacheWrite + tokens.output;

/** A time as a replay clock shows it, such as "4:05" or "1:02:05". */
export function clockOf(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const two = (value: number): string => String(value).padStart(2, "0");
  const minutes = Math.floor(seconds / 60) % 60;
  const hours = Math.floor(seconds / 3600);
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(seconds % 60)}`
    : `${minutes}:${two(seconds % 60)}`;
}

/** Active time since the start, without breaks over 5 min. */
export const offset = (at: string, spans: readonly Span[]): string =>
  clockOf(activeUntil(spans, Date.parse(at)));

/** A file as its path inside the project, or masked while names are hidden. */
export function fileName(
  file: string,
  { repoRoot, cwd, project }: SessionReplay,
  names: Names,
): string {
  if (names.hidden) return names.text(file, project);
  const path = file.replaceAll("\\", "/");
  for (const folder of [repoRoot, cwd]) {
    const root = `${(folder ?? "").replaceAll("\\", "/")}/`;
    if (root !== "/" && path.toLowerCase().startsWith(root.toLowerCase()))
      return path.slice(root.length);
  }
  return file;
}

export const countKind = (
  steps: readonly ReplayStep[],
  kind: ReplayStep["kind"],
): number => steps.filter((step) => step.kind === kind).length;

/** The facts about a session, for the page and for the copied summary. */
export function sessionFacts(replay: SessionReplay, names: Names) {
  const counted = (value: number): string =>
    isComplete(replay) ? count(value) : "…";
  return [
    ["Project", names.project(replay.project)],
    ["Started", dateTime(replay.startedAt)],
    ["Duration", duration(replay.activeMs)],
    [
      replay.models.length > 1 ? "Models" : "Model",
      replay.models.join(", ") || "None",
    ],
    ["Value", sessionValue(replay)],
    ["Prompts", counted(countKind(replay.steps, "prompt"))],
    ["Files changed", counted(changedFiles(replay.steps).length)],
    ["Tool calls", count(replay.toolCalls)],
    ["Errors", counted(countKind(replay.steps, "error"))],
  ] as const;
}

/** Code in a title is marked with backticks, if it is marked at all. */
const withoutCode = (text: string): string =>
  text.replace(/`+[^`]+(?:`+|$)/g, "[code]");

/** A plain-text summary without code, command output or secrets. */
export function summaryText(replay: SessionReplay, names: Names): string {
  const { steps, project, spans } = replay;
  const files = changedFiles(steps).map(
    ({ file, added, removed }) =>
      `- ${fileName(file, replay, names)} (+${added} -${removed})`,
  );
  const errors = steps.flatMap(({ kind, at, call, fix }) => {
    if (kind !== "error") return [];
    const tool =
      call === null ? "Claude Code" : (steps[call - 1]?.tool ?? "Tool");
    const later = fix === null ? "" : `, worked again in step ${fix}`;
    return [`- ${tool} failed at ${offset(at, spans)}${later}`];
  });
  const list = (name: string, lines: readonly string[]): string[] =>
    lines.length === 0 ? [] : ["", `${name}:`, ...lines];
  return [
    names.text(withoutCode(sessionTitle(names, replay)), project),
    ...sessionFacts(replay, names).map(([name, value]) => `${name}: ${value}`),
    ...list("Files", files),
    ...list("Errors", errors),
    "",
    "The value is estimated from API list prices.",
  ]
    .join("\n")
    .replace(/\[hidden:([a-z-]+)\]/g, "[hidden: $1]");
}
