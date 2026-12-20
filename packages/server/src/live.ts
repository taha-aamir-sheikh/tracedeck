import type { ServerResponse } from "node:http";
import type { RunningSession } from "./running.js";
import { safeJson } from "./safeJson.js";

/** Sessions stop running just by time passing, so this is checked without any log change. */
const CHECK_MS = 5000;
/** A page that stopped reading would otherwise fill memory. It connects again by itself. */
const MAX_WAITING_BYTES = 1_000_000;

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

  const sendAll = (event: string): void => {
    for (const client of clients)
      if (client.writableLength > MAX_WAITING_BYTES) client.destroy();
      else client.write(event);
  };

  const sendRunning = async (): Promise<void> => {
    if (clients.size === 0) return;
    const event = eventText("running", await readRunning());
    if (event === lastRunning) return;
    lastRunning = event;
    sendAll(event);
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
      sendAll(eventText("changed", { at: new Date(now()).toISOString() }));
      update();
    },
    close() {
      clearInterval(timer);
      for (const client of clients) client.end();
    },
  };
}
