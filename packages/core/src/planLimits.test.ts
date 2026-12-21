import { describe, expect, test } from "vitest";
import { dailyData } from "./dailyData.js";
import {
  HOUR,
  limitRow,
  MINUTE,
  MONDAY,
  promptRow,
  replyRow,
  summaryOf,
  type Row,
} from "./fixtures.js";
import { planLimits } from "./planLimits.js";
import { reportQuery, type ReportFilter } from "./reportQuery.js";
import { buildSessions } from "./sessions.js";
import { summaryData } from "./summaryData.js";

const DAY = 24 * HOUR;
const NOW = MONDAY + 2 * HOUR;

const queryOf = async (
  rows: readonly Row[],
  more: Partial<ReportFilter> = {},
) =>
  reportQuery(
    buildSessions([await summaryOf(rows)], () => null),
    {
      days: 14,
      matchesProject: () => true,
      plan: "max",
      now: NOW,
      timeZone: "UTC",
      ...more,
    },
  );

/** One reply of this value. */
const spend = (id: string, at: number, usd: number): Row => {
  const row = replyRow(id, at, id);
  const usage = { output_tokens: usd * 50_000 };
  return { ...row, message: { ...(row["message"] as Row), usage } };
};

/** A 5-hour window that stopped at its limit, `days` days ago. */
const limited = (days: number, usd: number): Row[] => {
  const start = MONDAY - days * DAY;
  return [
    spend(`c${days}`, start, usd),
    limitRow(`l${days}`, start + HOUR, "five_hour", start + 5 * HOUR),
  ];
};

describe("learned limits", () => {
  test("the usual 5-hour limit is the median of the hits, with their count and range", async () => {
    const rows = [...limited(4, 30), ...limited(3, 100), ...limited(2, 40)];
    const { fiveHour } = planLimits(await queryOf(rows));
    expect(fiveHour).toEqual({
      usualUsd: 40,
      lowUsd: 30,
      highUsd: 100,
      hits: 3,
    });
    const even = planLimits(await queryOf([...rows, ...limited(1, 50)]));
    expect(even.fiveHour).toMatchObject({ usualUsd: 45, hits: 4 });
  });

  test("the overview and the plan page learn the same limit, whatever the filter", async () => {
    const rows = [
      ...limited(4, 30),
      ...limited(3, 100),
      ...limited(2, 40),
      spend("now", NOW - HOUR, 10),
    ];
    for (const filter of [{}, { days: 1, matchesProject: () => false }]) {
      const query = await queryOf(rows, filter);
      const { fiveHour, openWindow } = planLimits(query);
      const forecast = summaryData(query).fiveHourWindow?.forecast;
      expect(forecast?.usualLimitUsd).toBe(fiveHour.usualUsd);
      expect(forecast?.hits).toBe(fiveHour.hits);
      expect(forecast?.usage.valueUsd).toBe(openWindow?.usedUsd);
      expect(fiveHour.usualUsd).toBe(40);
    }
  });

  test("without hits there is not enough data", async () => {
    const none = { usualUsd: null, lowUsd: null, highUsd: null, hits: 0 };
    expect(planLimits(await queryOf([]))).toMatchObject({
      fiveHour: none,
      weekly: none,
      openWindow: null,
      windows: [],
    });
    const used = planLimits(await queryOf([spend("a", NOW - HOUR, 5)]));
    expect(used).toMatchObject({ fiveHour: none, weekly: none });
    expect(used.openWindow?.usedUsd).toBeCloseTo(5);
  });

  test("a weekly limit is learned from weekly hits only", async () => {
    const resetsAt = MONDAY + DAY;
    const rows = [
      spend("a", MONDAY - 3 * DAY, 200),
      spend("b", MONDAY - 2 * DAY, 100),
      limitRow("l", MONDAY - DAY, "seven_day", resetsAt),
      limitRow("again", MONDAY - DAY + MINUTE, "seven_day", resetsAt),
    ];
    const { weekly, fiveHour } = planLimits(await queryOf(rows));
    expect(weekly).toEqual({
      usualUsd: 300,
      lowUsd: 300,
      highUsd: 300,
      hits: 1,
    });
    expect(fiveHour.hits).toBe(0);
  });

  test("windows of 14 days say which ones reached the limit, for every project", async () => {
    const rows = [...limited(20, 10), ...limited(3, 30), spend("x", NOW, 1)];
    const data = planLimits(
      await queryOf(rows, { matchesProject: () => false }),
    );
    expect(
      data.windows.map(({ usage, limitReached }) => [
        Math.round(usage.valueUsd),
        limitReached,
      ]),
    ).toEqual([
      [1, false],
      [30, true],
    ]);
  });
});

test("daily usage is split at midnight of the time zone", async () => {
  const rows = [
    promptRow("p", MONDAY - 2 * HOUR, "hi"),
    spend("a", MONDAY - HOUR, 2),
    spend("b", MONDAY + HOUR, 3),
  ];
  const days = dailyData(await queryOf(rows));
  expect(
    days.map(({ date, sessions, prompts, usage }) => [
      date,
      sessions,
      prompts,
      Math.round(usage.valueUsd),
    ]),
  ).toEqual([
    ["2026-01-04", 1, 1, 2],
    ["2026-01-05", 1, 0, 3],
  ]);
  const kolkata = await queryOf(rows, { timeZone: "Asia/Kolkata" });
  expect(dailyData(kolkata)).toHaveLength(1);
  expect(dailyData(await queryOf([]))).toEqual([]);
});
