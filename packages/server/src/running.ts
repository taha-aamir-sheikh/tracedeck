import { contextTokens, modelInfo, type Session } from "@tracedeck/core";
import type { PromptReader } from "./prompts.js";
import type { LogStore } from "./store.js";

export interface RunningSession {
  readonly id: string;
  /** Its place among all sessions, oldest first. */
  readonly number: number;
  readonly project: string;
  /** The last prompt, shortened. */
  readonly task: string | null;
  readonly contextTokens: number;
  /** Share of the model's context window in use, or null for an unknown model. */
  readonly contextFill: number | null;
  readonly tokens: Session["tokens"];
  /** Output tokens in each of the last 15 periods of 2 minutes. */
  readonly activity: readonly number[];
  readonly startedAt: string;
  readonly durationMs: number;
  readonly lastActiveAt: string;
}

const RUNNING_MS = 120_000;
const ACTIVITY_PARTS = 15;
const ACTIVITY_PART_MS = 120_000;

/** Whether a session was active in the last 2 minutes. */
export const isRunning = (endedAt: number, now: number): boolean =>
  endedAt >= now - RUNNING_MS;

function activityOf({ calls }: Session, now: number): number[] {
  // Fixed periods, so a quiet session gives the same numbers until the period ends.
  const end = Math.ceil(now / ACTIVITY_PART_MS) * ACTIVITY_PART_MS;
  const parts = Array.from({ length: ACTIVITY_PARTS }, () => 0);
  for (const { at, tokens } of calls) {
    const index =
      ACTIVITY_PARTS - 1 - Math.floor((end - 1 - at) / ACTIVITY_PART_MS);
    if (index >= 0 && index < ACTIVITY_PARTS)
      parts[index] = (parts[index] ?? 0) + tokens.output;
  }
  return parts;
}

/** Reads the sessions that were active in the last 2 minutes. */
export async function readRunning(
  store: LogStore,
  prompts: PromptReader,
  now: number,
): Promise<RunningSession[]> {
  const result: RunningSession[] = [];
  for (const [index, session] of store.sessions.entries()) {
    if (!isRunning(session.endedAt, now)) continue;
    // Subagents have a context of their own, so only the main log tells how full this one is.
    const call = store
      .logsOf(session.id)
      .filter((log) => !log.isSubagent)
      .flatMap(({ summary }) => summary.calls.at(-1) ?? [])
      .sort((a, b) => a.at - b.at)
      .at(-1);
    const used = call ? contextTokens(call.tokens) : 0;
    const size = call ? modelInfo(call.model)?.contextWindow : undefined;
    result.push({
      id: session.id,
      number: index + 1,
      project: session.project,
      task: await prompts.last(session.id),
      contextTokens: used,
      contextFill: size === undefined ? null : used / size,
      tokens: session.tokens,
      activity: activityOf(session, now),
      startedAt: new Date(session.startedAt).toISOString(),
      durationMs: session.activeMs,
      lastActiveAt: new Date(session.endedAt).toISOString(),
    });
  }
  return result;
}
