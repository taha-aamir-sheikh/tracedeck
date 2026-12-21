import { describe, expect, test } from "vitest";
import {
  HOUR,
  MONDAY,
  promptRow,
  replyRow,
  SECRETS,
  summaryOf,
  type Row,
} from "./fixtures.js";
import { reportQuery, type ReportFilter } from "./reportQuery.js";
import { buildSessions } from "./sessions.js";
import { summaryData } from "./summaryData.js";

const DAY = 24 * HOUR;
const NOW = MONDAY + 14 * HOUR;

async function dataOf(
  rows: readonly Row[],
  filter: Partial<ReportFilter> = {},
) {
  const sessions = buildSessions([await summaryOf(rows)], () => null);
  return summaryData(
    reportQuery(sessions, {
      days: 30,
      matchesProject: () => true,
      plan: "pro",
      now: NOW,
      timeZone: "UTC",
      ...filter,
    }),
  );
}

const ROWS = [
  promptRow("p1", NOW - 10 * DAY, "hello"),
  replyRow("r1", NOW - 10 * DAY, "m1"),
  replyRow("r2", NOW - HOUR, "m2"),
];

describe("summaryData", () => {
  test("spreads the value over time without losing any", async () => {
    const { valueOverTime, totals } = await dataOf(ROWS);
    const value = totals.usage.valueUsd;
    expect(value).toBeGreaterThan(0);
    expect(valueOverTime).toHaveLength(30);
    expect(valueOverTime.reduce((a, b) => a + b)).toBeCloseTo(value);
    expect(valueOverTime[20]).toBeCloseTo(value / 2);
    expect(valueOverTime[29]).toBeCloseTo(value / 2);
  });

  test("compares the value with the plan's price for the same days", async () => {
    const month = await dataOf(ROWS);
    expect(month.planPriceUsd).toBe(20);
    expect(month.planMultiple).toBeCloseTo(month.totals.usage.valueUsd / 20);
    const week = await dataOf(ROWS, { days: 7 });
    expect(week.planMultiple).toBeCloseTo(
      week.totals.usage.valueUsd / ((20 * 7) / 30),
    );
    expect(await dataOf(ROWS, { plan: "api" })).toMatchObject({
      planPriceUsd: null,
      planMultiple: null,
    });
  });

  test("tells when each project was last active", async () => {
    const { projects } = await dataOf(ROWS);
    expect(projects.map(({ lastActiveAt }) => lastActiveAt)).toEqual([
      new Date(NOW - HOUR).toISOString(),
    ]);
  });

  test("'today' starts at midnight in the given time zone", async () => {
    const today = await dataOf(ROWS, { days: "today" });
    expect(today.since).toBe("2026-01-05T00:00:00.000Z");
    expect(today.totals.usage.calls).toBe(1);
    const inKolkata = { days: "today", timeZone: "Asia/Kolkata" } as const;
    expect((await dataOf(ROWS, inKolkata)).since).toBe(
      "2026-01-04T18:30:00.000Z",
    );
  });

  test("counts hidden secrets by type, once per row, in the chosen days", async () => {
    const { text, secret, type } = SECRETS[1] ?? {
      text: "",
      secret: "",
      type: "",
    };
    const rows = [
      promptRow("a", NOW - 10 * DAY, text),
      promptRow("b", NOW - HOUR, `${text} and ${text}`),
      promptRow("b", NOW - HOUR, `${text} and ${text}`),
      promptRow("c", NOW - HOUR, `not a secret: [hidden:${type}]`),
    ];
    const all = await dataOf(rows);
    expect(all.secrets).toEqual([{ type, count: 3 }]);
    expect(JSON.stringify(all)).not.toContain(secret);
    expect((await dataOf(rows, { days: 7 })).secrets).toEqual([
      { type, count: 2 },
    ]);
  });

  test("is safe without any session", async () => {
    const empty = await dataOf([]);
    expect(empty).toMatchObject({
      projects: [],
      secrets: [],
      fiveHourWindow: null,
      planMultiple: 0,
    });
  });
});
