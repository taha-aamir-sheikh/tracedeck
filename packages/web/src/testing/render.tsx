import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach } from "vitest";
import { LiveContext, type Live } from "../live.js";

afterEach(cleanup);

export function show(content: ReactNode, live: Partial<Live> = {}) {
  const value: Live = {
    status: "live",
    running: [],
    updatedAt: null,
    onChange: () => () => undefined,
    ...live,
  };
  return render(<LiveContext value={value}>{content}</LiveContext>);
}
