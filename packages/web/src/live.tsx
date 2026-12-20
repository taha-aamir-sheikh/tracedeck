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

export type LiveStatus = "connecting" | "live" | "reconnecting" | "stopped";

export interface Live {
  readonly status: LiveStatus;
  /** Null until the first list arrives. */
  readonly running: readonly RunningSession[] | null;
  readonly updatedAt: string | null;
  /** Calls the listener whenever data should be loaded again. Returns a stop function. */
  readonly onChange: (listener: () => void) => () => void;
}

/** Moves the "now" marker and the burn rate along even when no log changes. */
const REFRESH_MS = 60_000;

export const LiveContext = createContext<Live>({
  status: "connecting",
  running: null,
  updatedAt: null,
  onChange: () => () => undefined,
});

export const useLive = (): Live => useContext(LiveContext);

export function LiveProvider({ children }: { readonly children: ReactNode }) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [running, setRunning] = useState<readonly RunningSession[] | null>(
    null,
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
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
    const events = new EventSource("/api/live");
    let wasLost = false;
    events.addEventListener("open", () => {
      setStatus("live");
      // Changes may have been missed while the connection was down.
      if (wasLost) notify();
    });
    events.addEventListener("error", () => {
      wasLost = true;
      setStatus(
        events.readyState === EventSource.CLOSED ? "stopped" : "reconnecting",
      );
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
      events.close();
    };
  }, []);

  const live = useMemo(
    () => ({ status, running, updatedAt, onChange }),
    [status, running, updatedAt, onChange],
  );
  return <LiveContext value={live}>{children}</LiveContext>;
}
