import { afterEach, expect } from "vitest";
import { blockNetwork, takeAttempts } from "./networkGuard.js";

blockNetwork();

afterEach(() => {
  expect(takeAttempts(), "connections to other computers").toEqual([]);
});
