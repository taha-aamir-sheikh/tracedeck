import { expect, test } from "vitest";
import { ago, sessionValue } from "./format.js";

test("a session with replies of unknown price says so instead of a quiet $0", () => {
  expect(sessionValue({ valueUsd: 2.5, unpricedCalls: 0 })).toBe("≈ $2.50");
  expect(sessionValue({ valueUsd: 0, unpricedCalls: 3 })).toBe("price unknown");
  expect(sessionValue({ valueUsd: 2.5, unpricedCalls: 1 })).toBe(
    "≈ $2.50 + price unknown",
  );
});

test("a time is told as how long ago it was, never in the future", () => {
  const now = "2026-01-14T14:08:00.000Z";
  const before = (ms: number) => new Date(Date.parse(now) - ms).toISOString();
  expect(ago(before(-60_000), now)).toBe("just now");
  expect(ago(before(30_000), now)).toBe("just now");
  expect(ago(before(59 * 60_000), now)).toBe("59m ago");
  expect(ago(before(2 * 3_600_000), now)).toBe("2h ago");
  expect(ago(before(50 * 3_600_000), now)).toBe("2d ago");
});
