import { expect, test } from "vitest";
import { APP_NAME } from "./index.js";

test("cli loads and resolves core through the workspace", () => {
  expect(APP_NAME).toBe("TraceDeck");
});
