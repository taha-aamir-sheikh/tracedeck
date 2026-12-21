import { expect, test } from "vitest";
import { sessionValue } from "./format.js";

test("a session with replies of unknown price says so instead of a quiet $0", () => {
  expect(sessionValue({ valueUsd: 2.5, unpricedCalls: 0 })).toBe("≈ $2.50");
  expect(sessionValue({ valueUsd: 0, unpricedCalls: 3 })).toBe("price unknown");
  expect(sessionValue({ valueUsd: 2.5, unpricedCalls: 1 })).toBe(
    "≈ $2.50 + price unknown",
  );
});
