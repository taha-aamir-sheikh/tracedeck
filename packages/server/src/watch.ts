import { watch, type FSWatcher } from "node:fs";

const GATHER_MS = 150;
/** Leaves time to read the logs and still show a new row within 2 seconds. */
const POLL_MS = 1000;
/** Even a working watcher can miss an event, so look again now and then. */
const SAFETY_POLL_MS = 30_000;

export interface LogWatcher {
  readonly mode: "watching" | "polling";
  close(): void;
}

type Watch = typeof watch;

/** Runs `refresh` soon after a log changes. Bursts become one run, and runs never overlap. */
export function watchLogs(
  projects: string,
  refresh: () => Promise<void>,
  startWatch: Watch = watch,
): LogWatcher {
  let mode: LogWatcher["mode"] = "polling";
  let watcher: FSWatcher | null = null;
  let gathering: NodeJS.Timeout | null = null;
  let running = false;
  let again = false;
  let closed = false;

  const schedule = (): void => {
    if (closed || gathering) return;
    if (running) {
      again = true;
      return;
    }
    gathering = setTimeout(() => {
      gathering = null;
      running = true;
      void refresh()
        .catch(() => undefined)
        .then(() => {
          running = false;
          if (!again) return;
          again = false;
          schedule();
        });
    }, GATHER_MS);
  };

  const poll = (): void => {
    watcher?.close();
    watcher = null;
    mode = "polling";
    clearInterval(timer);
    if (!closed) timer = setInterval(schedule, POLL_MS);
  };
  let timer = setInterval(schedule, SAFETY_POLL_MS);

  try {
    watcher = startWatch(projects, { recursive: true }, (_event, name) => {
      if (name === null || name.endsWith(".jsonl")) schedule();
    });
    mode = "watching";
    watcher.on("error", poll);
  } catch {
    poll();
  }

  return {
    get mode() {
      return mode;
    },
    close() {
      closed = true;
      watcher?.close();
      clearInterval(timer);
      if (gathering) clearTimeout(gathering);
    },
  };
}
