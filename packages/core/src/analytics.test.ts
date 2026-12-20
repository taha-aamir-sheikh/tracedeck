import { describe, expect, test } from "vitest";
import {
  callAt,
  HOUR,
  MINUTE,
  MONDAY,
  replyRow,
  resultRow,
  summaryOf,
  toolRow,
  type Row,
} from "./fixtures.js";
import { limitEvents } from "./limits.js";
import { pluginsUsed } from "./plugins.js";
import {
  callValue,
  modelInfo,
  PRICING,
  usageBetween,
  usageOf,
} from "./pricing.js";
import { promptsByHour } from "./rhythm.js";
import { buildSessions, type Session } from "./sessions.js";
import { wasteSignals } from "./waste.js";
import { weeklyPace } from "./weekly.js";
import { fiveHourWindows } from "./windows.js";

const DAY = 24 * HOUR;
const MILLION = 1_000_000;

describe("pricing", () => {
  test("prices each kind of token", () => {
    const value = (tokens: Parameters<typeof callAt>[1]) =>
      callValue(callAt(MONDAY, tokens));
    expect(value({ input: MILLION })).toBeCloseTo(4);
    expect(value({ output: MILLION })).toBeCloseTo(20);
    expect(value({ cacheRead: MILLION })).toBeCloseTo(0.2);
    expect(value({ cacheWrite: MILLION })).toBeCloseTo(5);
    expect(value({ cacheWrite: MILLION, cacheWrite1h: MILLION })).toBeCloseTo(
      8,
    );
  });

  test("uses the higher Haiku 5.5 price only for prompts over 100,000 tokens", () => {
    const haiku = { model: "claude-haiku-5-5" };
    expect(callValue(callAt(MONDAY, { input: 100_000 }, haiku))).toBeCloseTo(
      0.01,
    );
    expect(callValue(callAt(MONDAY, { input: 100_001 }, haiku))).toBeCloseTo(
      0.05,
    );
  });

  test("finds dated model ids and leaves unknown models unpriced", () => {
    expect(modelInfo("claude-haiku-4-5-20251001")).toBe(
      modelInfo("claude-haiku-4-5"),
    );
    expect(modelInfo("constructor")).toBeNull();
    const usage = usageOf([
      callAt(MONDAY, { output: 5 }, { model: "claude-unknown" }),
    ]);
    expect(usage).toMatchObject({
      calls: 1,
      valueUsd: 0,
      unpricedCalls: 1,
      tokens: { output: 5 },
    });
  });

  test("records where and when prices were checked", () => {
    expect(PRICING.source).toMatch(/^https:\/\/platform\.claude\.com\//);
    expect(PRICING.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const { price, contextWindow } of Object.values(PRICING.models)) {
      expect(price.cacheWrite5m).toBeCloseTo(price.input * 1.25);
      expect(price.cacheWrite1h).toBeCloseTo(price.input * 2);
      expect(contextWindow).toBeGreaterThanOrEqual(200_000);
    }
  });

  test("includes the start of a period but not its end", () => {
    const calls = [callAt(0), callAt(5), callAt(10)];
    expect(usageBetween(calls, 0, 10).calls).toBe(2);
    expect(usageOf([])).toMatchObject({ calls: 0, valueUsd: 0 });
  });
});

describe("fiveHourWindows", () => {
  test("estimates windows from the first reply, rounded down to 10 minutes", () => {
    const calls = [
      17 * MINUTE,
      4 * HOUR,
      5 * HOUR + 9 * MINUTE,
      5 * HOUR + 11 * MINUTE,
    ];
    const windows = fiveHourWindows(
      calls.map((offset) => callAt(MONDAY + offset)),
      [],
    );
    expect(windows).toEqual([
      {
        start: MONDAY + 10 * MINUTE,
        end: MONDAY + 5 * HOUR + 10 * MINUTE,
        source: "estimated",
      },
      {
        start: MONDAY + 5 * HOUR + 10 * MINUTE,
        end: MONDAY + 10 * HOUR + 10 * MINUTE,
        source: "estimated",
      },
    ]);
  });

  test("uses logged reset times and never overlaps them", () => {
    const resetsAt = MONDAY + 8 * HOUR;
    const hit = { at: MONDAY + 6 * HOUR, type: "five_hour", resetsAt };
    const calls = [HOUR, 4 * HOUR, 8 * HOUR + MINUTE].map((offset) =>
      callAt(MONDAY + offset),
    );
    expect(fiveHourWindows(calls, [hit, hit])).toEqual([
      { start: MONDAY + HOUR, end: MONDAY + 3 * HOUR, source: "estimated" },
      { start: MONDAY + 3 * HOUR, end: resetsAt, source: "logged" },
      { start: resetsAt, end: resetsAt + 5 * HOUR, source: "estimated" },
    ]);
  });

  test("ignores weekly limits and empty logs", () => {
    const weekly = { at: MONDAY, type: "seven_day", resetsAt: MONDAY + DAY };
    expect(fiveHourWindows([], [weekly])).toEqual([]);
  });
});

describe("limitEvents", () => {
  const calls = [
    callAt(MONDAY - 2 * DAY),
    callAt(MONDAY + HOUR),
    callAt(MONDAY + 4 * HOUR),
  ];

  test("merges repeats and reports usage up to the first hit", () => {
    const five = { type: "five_hour", resetsAt: MONDAY + 5 * HOUR };
    const events = limitEvents(
      [
        { ...five, at: MONDAY + 4.5 * HOUR },
        { ...five, at: MONDAY + 2 * HOUR },
        { type: "seven_day", resetsAt: MONDAY + DAY, at: MONDAY + 3 * HOUR },
      ],
      calls,
    );
    expect(
      events.map(({ at, type, usage }) => [at, type, usage?.calls]),
    ).toEqual([
      [MONDAY + 2 * HOUR, "five_hour", 1],
      [MONDAY + 3 * HOUR, "seven_day", 2],
    ]);
  });

  test("keeps limits of an unknown kind or without a reset time", () => {
    const events = limitEvents(
      [
        { at: MONDAY, type: "unknown", resetsAt: null },
        { at: MONDAY, type: "five_hour", resetsAt: null },
      ],
      calls,
    );
    expect(events.map((event) => event.usage)).toEqual([null, null]);
  });
});

describe("weeklyPace", () => {
  const dollars = (at: number, usd: number) =>
    callAt(at, { output: (usd / 20) * MILLION });

  test("compares this week with earlier weeks at the same point", () => {
    const calls = [
      dollars(MONDAY + HOUR, 10),
      dollars(MONDAY + 5 * DAY, 100),
      dollars(MONDAY + 14 * DAY + HOUR, 15),
    ];
    const result = weeklyPace(calls, MONDAY + 15 * DAY, "UTC");
    expect(
      result.weeks.map(({ week, usage }) => [week, Math.round(usage.valueUsd)]),
    ).toEqual([
      ["2026-01-05", 110],
      ["2026-01-12", 0],
      ["2026-01-19", 15],
    ]);
    expect(result.thisWeekUsd).toBeCloseTo(15);
    expect(result.averageByNowUsd).toBeCloseTo(5);
    expect(result.pace).toBeCloseTo(3);
  });

  test("splits this week into days and knows a usual day", () => {
    const calls = [
      dollars(MONDAY + HOUR, 70),
      dollars(MONDAY + 7 * DAY + HOUR, 5),
      dollars(MONDAY + 9 * DAY + HOUR, 15),
    ];
    const result = weeklyPace(calls, MONDAY + 9 * DAY + 2 * HOUR, "UTC");
    expect(result.today).toBe(2);
    expect(result.daysUsd.map(Math.round)).toEqual([5, 0, 15, 0, 0, 0, 0]);
    expect(result.averageDayUsd).toBeCloseTo(10);
    expect(weeklyPace([], MONDAY, "UTC").averageDayUsd).toBeNull();
  });

  test("has no pace without a full earlier week", () => {
    const calls = [
      dollars(MONDAY + 3 * DAY, 10),
      dollars(MONDAY + 7 * DAY, 10),
    ];
    expect(weeklyPace(calls, MONDAY + 8 * DAY, "UTC")).toMatchObject({
      averageByNowUsd: null,
      pace: null,
    });
    expect(weeklyPace([], MONDAY, "UTC")).toMatchObject({
      thisWeekUsd: 0,
      pace: null,
    });
  });

  test("starts the week on Monday in the given time zone", () => {
    const sundayNightUtc = [dollars(MONDAY - HOUR, 10)];
    const firstWeek = (zone: string) =>
      weeklyPace(sundayNightUtc, MONDAY, zone).weeks[0]?.week;
    expect(firstWeek("UTC")).toBe("2025-12-29");
    expect(firstWeek("Asia/Tashkent")).toBe("2026-01-05");
  });
});

describe("promptsByHour", () => {
  test("counts prompts in local time, Monday first", () => {
    const prompts = [MONDAY, MONDAY + 30 * MINUTE, MONDAY - HOUR].map((at) => ({
      id: String(at),
      at,
      words: 1,
    }));
    const utc = promptsByHour(prompts, "UTC");
    expect(utc[0]?.[0]).toBe(2);
    expect(utc[6]?.[23]).toBe(1);
    expect(promptsByHour(prompts, "Asia/Tashkent")[0]?.[5]).toBe(2);
    expect(promptsByHour([], "UTC").flat()).toEqual(Array<number>(168).fill(0));
  });
});

describe("wasteSignals", () => {
  async function sessionOf(rows: readonly Row[]): Promise<Session> {
    const [session] = buildSessions([await summaryOf(rows)], () => null);
    if (!session) throw new Error("expected a session");
    return session;
  }
  const bash = (results: readonly boolean[]): Row[] =>
    results.flatMap((failed, index) => [
      toolRow(`c${index}`, MONDAY, `t${index}`, "Bash"),
      resultRow(`r${index}`, MONDAY, `t${index}`, failed),
    ]);

  test("finds nothing in a normal session", async () => {
    expect(
      wasteSignals(await sessionOf(bash([true, true, false, true]))),
    ).toEqual([]);
  });

  test("reports each run of 3 or more failures once, with its length", async () => {
    const session = await sessionOf(
      bash([true, true, true, true, false, true, true, true]),
    );
    expect(wasteSignals(session)).toEqual([
      { kind: "repeated-failure", tool: "Bash", failures: 4 },
      { kind: "repeated-failure", tool: "Bash", failures: 3 },
    ]);
  });

  test("reports context above 75%, but not at exactly 75%", async () => {
    const session = await sessionOf([replyRow("a", MONDAY, "m1")]);
    const withInput = (input: number, model = "claude-opus-5-5"): Session => ({
      ...session,
      calls: [callAt(MONDAY, { input }, { model })],
    });
    expect(wasteSignals(withInput(750_000))).toEqual([]);
    expect(wasteSignals(withInput(800_000))).toEqual([
      { kind: "high-context", peakShare: 0.8, calls: 1 },
    ]);
    expect(wasteSignals(withInput(800_000, "claude-unknown"))).toEqual([]);
  });

  test("reports sessions over 4 active hours", async () => {
    const session = await sessionOf([replyRow("a", MONDAY, "m1")]);
    expect(wasteSignals({ ...session, activeMs: 4 * HOUR })).toEqual([]);
    expect(wasteSignals({ ...session, activeMs: 5 * HOUR })).toEqual([
      { kind: "long-session", activeMs: 5 * HOUR },
    ]);
  });
});

describe("pluginsUsed", () => {
  test("counts replies per plugin, and is empty when logs show none", () => {
    const plugins = ["one", "two", "two", null];
    const calls = plugins.map((plugin, index) => callAt(index, {}, { plugin }));
    expect(pluginsUsed(calls)).toEqual([
      { name: "two", replies: 2 },
      { name: "one", replies: 1 },
    ]);
    expect(pluginsUsed([callAt(0)])).toEqual([]);
  });
});
