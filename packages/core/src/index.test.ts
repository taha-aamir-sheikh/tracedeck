import { expect, test } from "vitest";
import { APP_NAME } from "./index.js";

test("core loads", () => {
  expect(APP_NAME).toBe("AgentDeck");
});
