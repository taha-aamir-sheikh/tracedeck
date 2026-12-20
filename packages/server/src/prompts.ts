import { findPrompt, type Session } from "@tracedeck/core";
import { readBytes } from "./logs.js";
import type { LogStore, SessionLog } from "./store.js";

/** The last prompt is nearly always near the end, and logs can be gigabytes long. */
const TAIL_BYTES = 4 * 1024 * 1024;

export interface PromptReader {
  /** The first sentence of the first prompt. */
  title(sessionId: string): Promise<string | null>;
  /** The last prompt of a session, shortened, which tells what it is working on. */
  last(sessionId: string): Promise<string | null>;
}

async function lastIn(
  { path, offset }: SessionLog,
  promptId: string,
): Promise<string | null> {
  const tail = Math.max(0, offset - TAIL_BYTES);
  const found = await findPrompt(readBytes(path, tail, offset), promptId);
  return found === null && tail > 0
    ? findPrompt(readBytes(path, 0, offset), promptId)
    : found;
}

const titleIn = (
  { path, offset }: SessionLog,
  promptId: string,
): Promise<string | null> =>
  findPrompt(readBytes(path, 0, offset), promptId, "title");

/** Reads prompts from the logs when asked. They stay in memory and are never written to disk. */
export function promptReader(store: LogStore): PromptReader {
  const known = new Map<string, string | null>();

  const read = async (
    sessionId: string,
    pick: (session: Session) => { readonly id: string } | undefined,
    find: typeof lastIn,
  ): Promise<string | null> => {
    const session = store.sessions.find(({ id }) => id === sessionId);
    const promptId = session && pick(session)?.id;
    if (promptId === undefined) return null;
    // The first prompt can also be the last one, as a title and as a line.
    const key = `${find.name} ${promptId}`;
    const saved = known.get(key);
    if (saved !== undefined) return saved;
    let text: string | null = null;
    for (const log of store.logsOf(sessionId))
      if (!log.isSubagent) text ??= await find(log, promptId);
    known.set(key, text);
    return text;
  };

  return {
    title: (id) => read(id, ({ prompts }) => prompts[0], titleIn),
    last: (id) => read(id, ({ prompts }) => prompts.at(-1), lastIn),
  };
}
