import type { ServerResponse } from "node:http";
import type { RunningSession } from "./running.js";
import { safeJson } from "./safeJson.js";

/** Sessions stop running just by time passing, so this is checked without any log change. */
const CHECK_MS = 5000;

export interface LiveEvents {
  connect(response: ServerResponse): void;
  /** Tells every open page that the logs changed. */
  changed(): void;
  close(): void;
}

const eventText = (name: string, data: unknown): string =>
  `event: ${name}\ndata: ${safeJson(data)}\n\n`;

export function liveEvents(
  readRunning: () => Promise<RunningSession[]>,
  now: () => number,
): LiveEvents {
  const clients = new Set<ServerResponse>();
  let lastRunning = "";

  const sendRunning = async (): Promise<void> => {
    if (clients.size === 0) return;
    const event = eventText("running", await readRunning());
    if (event === lastRunning) return;
    lastRunning = event;
    for (const client of clients) client.write(event);
  };
  const update = (): void => void sendRunning().catch(() => undefined);
  const timer = setInterval(update, CHECK_MS);

  return {
    connect(response) {
      clients.add(response);
      response.on("close", () => clients.delete(response));
      response.write(": connected\n\n");
      // Forget the last event, so this page gets the current list too.
      lastRunning = "";
      update();
    },
    changed() {
      const event = eventText("changed", { at: new Date(now()).toISOString() });
      for (const client of clients) client.write(event);
      update();
    },
    close() {
      clearInterval(timer);
      for (const client of clients) client.end();
    },
  };
}
