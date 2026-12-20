import { describe, expect, test } from "vitest";
import { callAt, HOUR, MINUTE, MONDAY } from "./fixtures.js";
import { windowForecast } from "./forecast.js";
import type { LimitHit } from "./summary.js";
import type { UsageWindow } from "./windows.js";

const DAY = 24 * HOUR;
const NOW = MONDAY + 2 * HOUR;
const OPEN: UsageWindow = {
  start: MONDAY,
  end: MONDAY + 5 * HOUR,
  source: "estimated",
};

const dollars = (at: number, usd: number) =>
  callAt(at, { output: usd * 50_000 });

const hitAt = (at: number, type = "five_hour"): LimitHit => ({
  at,
  type,
  resetsAt: at + HOUR,
});

/** One earlier window per value, a day apart, each stopped by its limit. */
const earlier = (...values: readonly number[]) => ({
  calls: values.map((usd, index) =>
    dollars(MONDAY - (values.length - index) * DAY, usd),
  ),
  limits: values.map((_usd, index) =>
    hitAt(MONDAY - (values.length - index) * DAY + MINUTE),
  ),
});

describe("windowForecast", () => {
  test("projects when the median earlier limit is reached", () => {
    const { calls, limits } = earlier(30, 100, 40);
    const used = [dollars(MONDAY + MINUTE, 10), dollars(NOW - MINUTE, 10)];
    const result = windowForecast(
      OPEN,
      [...calls, ...used],
      limits,
      "pro",
      NOW,
    );
    expect(result.usualLimitUsd).toBeCloseTo(40);
    expect(result.hits).toBe(3);
    expect(result.usage.valueUsd).toBeCloseTo(20);
    expect(result.burnUsdPerHour).toBeCloseTo(10);
    expect(result.projectedLimitAt).toBe(NOW + 2 * HOUR);
    expect(result.limitReachedAt).toBeNull();
  });

  test("projects nothing after the reset, without a rate, or past the limit", () => {
    const { calls, limits } = earlier(40);
    const projected = (...used: ReturnType<typeof dollars>[]) =>
      windowForecast(OPEN, [...calls, ...used], limits, "pro", NOW)
        .projectedLimitAt;
    expect(projected(dollars(NOW - MINUTE, 1))).toBeNull();
    expect(projected(dollars(MONDAY, 20))).toBeNull();
    expect(projected(dollars(NOW - MINUTE, 50))).toBeNull();
  });

  test("has no usual limit without hits, and ignores weekly limits", () => {
    const calls = [dollars(MONDAY - DAY, 40), dollars(NOW - MINUTE, 10)];
    const weekly = [hitAt(MONDAY - DAY + MINUTE, "seven_day")];
    expect(windowForecast(OPEN, calls, weekly, "pro", NOW)).toMatchObject({
      usualLimitUsd: null,
      hits: 0,
      projectedLimitAt: null,
    });
    expect(windowForecast(OPEN, [], [], "pro", NOW).burnUsdPerHour).toBe(0);
  });

  test("learns from the latest 10 hits only", () => {
    const values = [
      ...Array<number>(10).fill(500),
      ...Array<number>(10).fill(40),
    ];
    const { calls, limits } = earlier(...values);
    const result = windowForecast(OPEN, calls, limits, "pro", NOW);
    expect(result.hits).toBe(10);
    expect(result.usualLimitUsd).toBeCloseTo(40);
  });

  test("on plans without a 5-hour limit, forgets hits older than 30 days", () => {
    const at = MONDAY - 40 * DAY;
    const hits = (plan: string) =>
      windowForecast(OPEN, [dollars(at, 40)], [hitAt(at + MINUTE)], plan, NOW)
        .hits;
    expect(["pro", "max", "ultra", "api"].map(hits)).toEqual([1, 1, 0, 0]);
  });

  test("says when this window already hit its limit", () => {
    const at = MONDAY + HOUR;
    const calls = [dollars(MONDAY + MINUTE, 40)];
    const result = windowForecast(OPEN, calls, [hitAt(at)], "pro", NOW);
    expect(result.limitReachedAt).toBe(at);
  });
});
