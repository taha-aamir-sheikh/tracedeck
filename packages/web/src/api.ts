import { useCallback, useEffect, useState } from "react";
import { demoAnswer } from "./demo.js";
import { useLive } from "./live.js";

export interface Loadable<T> {
  readonly data: T | null;
  readonly failed: boolean;
  /** The server answers, but has nothing at this path. */
  readonly missing?: boolean;
  readonly reload: () => void;
}

export type Range = "today" | "7" | "30";

export const RANGE_NAMES: Readonly<Record<Range, string>> = {
  today: "today",
  "7": "last 7 days",
  "30": "last 30 days",
};

/** "today" or "in the last 7 days", to follow a number. */
export const inRange = (range: Range): string =>
  range === "today" ? "today" : `in the ${RANGE_NAMES[range]}`;

export interface Filter {
  readonly range: Range;
  readonly project: string | null;
}

export function apiPath(
  name: "summary" | "projects" | "sessions" | "daily",
  { range, project }: Filter,
  search = "",
): string {
  const params = new URLSearchParams({ days: range });
  if (project !== null) params.set("project", project);
  if (search !== "") params.set("q", search);
  return `/api/${name}?${params.toString()}`;
}

class NotFound extends Error {}

export async function getJson<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  if (import.meta.env.DEMO) {
    const answer = await demoAnswer(path);
    if (answer === undefined) throw new NotFound(path);
    return answer as T;
  }
  const response = await fetch(path, { signal: signal ?? null });
  if (response.status === 404) throw new NotFound(path);
  if (!response.ok) throw new Error(`${path} gave ${response.status}`);
  return (await response.json()) as T;
}

/**
 * Loads an API path, and again on every change if it `follows`. Requests never overlap.
 * Without a path it waits.
 */
export function useApi<T>(path: string | null, follows = true): Loadable<T> {
  const { onChange } = useLive();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    readonly path: string | null;
    readonly data: T | null;
    readonly failed: boolean;
    readonly missing?: boolean;
  }>({ path, data: null, failed: false });

  useEffect(() => {
    if (path === null) return;
    let active = true;
    const left = new AbortController();
    let loading = false;
    let again = false;
    const load = async (): Promise<void> => {
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      try {
        const data = await getJson<T>(path, left.signal);
        if (active) setState({ path, data, failed: false });
      } catch (error) {
        const missing = error instanceof NotFound;
        // Numbers of this same path stay on screen. The live indicator shows the problem.
        if (active)
          setState((old) =>
            old.path === path && old.data !== null
              ? old
              : { path, data: null, failed: true, missing },
          );
      }
      loading = false;
      if (active && again) {
        again = false;
        void load();
      }
    };
    void load();
    const stop = follows ? onChange(() => void load()) : undefined;
    return () => {
      active = false;
      // The server stops reading then, which can take seconds for a long session.
      left.abort();
      stop?.();
    };
  }, [path, attempt, follows, onChange]);

  const reload = useCallback(() => {
    setState((old) => ({ ...old, failed: false }));
    setAttempt((count) => count + 1);
  }, []);
  const { data, failed, missing = false } = state;
  return { data, failed, missing, reload };
}
