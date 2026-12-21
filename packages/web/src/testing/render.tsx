import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { LiveContext, type Live } from "../live.js";

/** Says whether the screen is as narrow as a phone. jsdom has no screen. */
export const setNarrow = (matches: boolean): void => {
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches }),
  );
};

beforeEach(() => {
  setNarrow(false);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export function show(content: ReactNode, live: Partial<Live> = {}) {
  const value: Live = {
    status: "live",
    running: [],
    updatedAt: null,
    lostAt: null,
    onChange: () => () => undefined,
    ...live,
  };
  return render(<LiveContext value={value}>{content}</LiveContext>);
}
