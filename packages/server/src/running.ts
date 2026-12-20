import {
  contextTokens,
  findPrompt,
  modelInfo,
  type Session,
} from "@tracedeck/core";
import { readBytes } from "./logs.js";
import type { LogStore, SessionLog } from "./store.js";

export interface RunningSession {
  readonly id: string;
  readonly project: string;
  /** The last prompt, shortened. */
  readonly task: string | null;
  readonly contextTokens: number;
  /** Share of the model's context window in use, or null for an unknown model. */
  readonly contextFill: number | null;
  readonly tokens: Session["tokens"];
  readonly durationMs: number;
  readonly lastActiveAt: string;
}

const RUNNING_MS = 120_000;
/** The last prompt is nearly always near the end, and logs can be gigabytes long. */
const TAIL_BYTES = 4 * 1024 * 1024;

async function promptIn(
  { path, offset }: SessionLog,
  promptId: string,
): Promise<string | null> {
  const tail = Math.max(0, offset - TAIL_BYTES);
  const found = await findPrompt(readBytes(path, tail, offset), promptId);
  return found === null && tail > 0
    ? findPrompt(readBytes(path, 0, offset), promptId)
    : found;
}

/** Returns a reader of the sessions that were active in the last 2 minutes. */
export function runningReader(
  store: LogStore,
  now: () => number,
): () => Promise<RunningSession[]> {
  let tasks = new Map<string, string | null>();

  const taskOf = async (
    session: Session,
    logs: readonly SessionLog[],
  ): Promise<string | null> => {
    const promptId = session.prompts.at(-1)?.id;
    if (promptId === undefined) return null;
    const known = tasks.get(promptId);
    if (known !== undefined) return known;
    let task: string | null = null;
    for (const log of logs) task ??= await promptIn(log, promptId);
    tasks.set(promptId, task);
    return task;
  };

  return async () => {
    const running = store.sessions.filter(
      (session) => session.endedAt >= now() - RUNNING_MS,
    );
    const result: RunningSession[] = [];
    for (const session of running) {
      // Subagents have a context of their own, so only the main log tells how full this one is.
      const logs = store.logsOf(session.id).filter((log) => !log.isSubagent);
      const call = logs
        .flatMap(({ summary }) => summary.calls.at(-1) ?? [])
        .sort((a, b) => a.at - b.at)
        .at(-1);
      const used = call ? contextTokens(call.tokens) : 0;
      const size = call ? modelInfo(call.model)?.contextWindow : undefined;
      result.push({
        id: session.id,
        project: session.project,
        task: await taskOf(session, logs),
        contextTokens: used,
        contextFill: size === undefined ? null : used / size,
        tokens: session.tokens,
        durationMs: session.activeMs,
        lastActiveAt: new Date(session.endedAt).toISOString(),
      });
    }
    const current = new Set(running.map(({ prompts }) => prompts.at(-1)?.id));
    tasks = new Map([...tasks].filter(([id]) => current.has(id)));
    return result;
  };
}
