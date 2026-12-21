import type { RunningSession } from "@tracedeck/server";
import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { demoRunning } from "./demo.js";

export type LiveStatus =
  "connecting" | "live" | "reconnecting" | "stopped" | "demo";

export interface Live {
  readonly status: LiveStatus;
  /** Null until the first list arrives. */
  readonly running: readonly RunningSession[] | null;
  readonly updatedAt: string | null;
  /** When the connection was lost, so the data shown is from then. Null while connected. */
  readonly lostAt: string | null;
  /** Calls the listener whenever data should be loaded again. Returns a stop function. */
  readonly onChange: (listener: () => void) => () => void;
}

/** Moves the "now" marker and the burn rate along even when no log changes. */
const REFRESH_MS = 60_000;
/** A restart takes a few seconds, so only a longer silence means that TraceDeck stopped. */
const GIVE_UP_MS = 10_000;

export const LiveContext = createContext<Live>({
  status: "connecting",
  running: null,
  updatedAt: null,
  lostAt: null,
  onChange: () => () => undefined,
});

export const useLive = (): Live => useContext(LiveContext);

export function LiveProvider({ children }: { readonly children: ReactNode }) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [running, setRunning] = useState<readonly RunningSession[] | null>(
    null,
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [lostAt, setLostAt] = useState<string | null>(null);
  const listeners = useRef(new Set<() => void>());

  const onChange = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    const notify = (): void => {
      for (const listener of listeners.current) listener();
    };
    if (import.meta.env.DEMO) {
      setStatus("demo");
      void demoRunning().then((list) => {
        setRunning(list as RunningSession[]);
      });
      return;
    }
    const events = new EventSource("/api/live");
    let wasLost = false;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    const stop = (): void => {
      clearTimeout(giveUp);
      giveUp = undefined;
      setStatus("stopped");
    };
    events.addEventListener("open", () => {
      clearTimeout(giveUp);
      giveUp = undefined;
      setStatus("live");
      setLostAt(null);
      // Changes may have been missed while the connection was down.
      if (wasLost) notify();
    });
    events.addEventListener("error", () => {
      wasLost = true;
      setLostAt((old) => old ?? new Date().toISOString());
      if (events.readyState === EventSource.CLOSED) stop();
      else if (giveUp === undefined) {
        setStatus((old) => (old === "stopped" ? old : "reconnecting"));
        giveUp = setTimeout(stop, GIVE_UP_MS);
      }
    });
    events.addEventListener("running", (event: MessageEvent<string>) => {
      setRunning(JSON.parse(event.data) as RunningSession[]);
    });
    events.addEventListener("changed", (event: MessageEvent<string>) => {
      setUpdatedAt((JSON.parse(event.data) as { at: string }).at);
      notify();
    });
    const timer = setInterval(notify, REFRESH_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(giveUp);
      events.close();
    };
  }, []);

  const live = useMemo(
    () => ({ status, running, updatedAt, lostAt, onChange }),
    [status, running, updatedAt, lostAt, onChange],
  );
  return <LiveContext value={live}>{children}</LiveContext>;
}
