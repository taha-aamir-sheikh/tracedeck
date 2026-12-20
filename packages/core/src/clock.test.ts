import { expect, test } from "vitest";
import { startOfDay } from "./clock.js";

test.each([
  ["UTC", "2026-01-05T14:08:30.500Z", "2026-01-05T00:00:00.000Z"],
  ["UTC", "2026-01-05T00:00:00.000Z", "2026-01-05T00:00:00.000Z"],
  ["Asia/Kolkata", "2026-01-05T20:00:00.000Z", "2026-01-05T18:30:00.000Z"],
  // The clock goes forward, then back, between midnight and noon.
  ["America/New_York", "2026-03-08T16:00:00.000Z", "2026-03-08T05:00:00.000Z"],
  ["America/New_York", "2026-11-01T17:00:00.000Z", "2026-11-01T04:00:00.000Z"],
  // This day has no midnight: it starts at 1:00.
  ["America/Santiago", "2026-09-06T15:00:00.000Z", "2026-09-06T04:00:00.000Z"],
])("in %s the day of %s starts at %s", (zone, at, start) => {
  expect(new Date(startOfDay(Date.parse(at), zone)).toISOString()).toBe(start);
});
