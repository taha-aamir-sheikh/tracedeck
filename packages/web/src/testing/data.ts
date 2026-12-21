import type { PlanLimits, ReplayStep, SummaryData } from "@tracedeck/core";
import type {
  ConfigReply,
  RunningSession,
  SecretReport,
  SessionReplay,
  SessionRow,
} from "@tracedeck/server";
import type { Loadable } from "../api.js";

type Window = NonNullable<SummaryData["fiveHourWindow"]>;
export type Forecast = Window["forecast"];

const TOKENS = {
  input: 1000,
  output: 250_000,
  cacheWrite: 0,
  cacheWrite1h: 0,
  cacheRead: 0,
};

const usage = (valueUsd: number): SummaryData["totals"]["usage"] => ({
  calls: 10,
  tokens: TOKENS,
  valueUsd,
  unpricedCalls: 0,
});

export const NO_USAGE = { ...usage(0), calls: 0 };

export const openWindow = (forecast: Partial<Forecast> = {}): Window => ({
  start: "2026-01-14T11:20:00.000Z",
  end: "2026-01-14T16:20:00.000Z",
  source: "estimated",
  usage: usage(20),
  forecast: {
    usage: usage(20),
    usualLimitUsd: 40,
    hits: 6,
    burnUsdPerHour: 12,
    limitReachedAt: null,
    projectedLimitAt: "2026-01-14T15:48:00.000Z",
    ...forecast,
  },
});

export const summary = (more: Partial<SummaryData> = {}): SummaryData => ({
  coverage: "This PC's Claude Code usage only",
  plan: "pro",
  now: "2026-01-14T14:08:00.000Z",
  since: "2025-12-15T14:08:00.000Z",
  totals: {
    sessions: 3,
    activeMs: 7_200_000,
    prompts: 12,
    toolCalls: 40,
    errors: 1,
    usage: usage(94),
  },
  valueOverTime: [1, 5, 2, 8],
  planPriceUsd: 20,
  planMultiple: 4.7,
  secrets: [
    { type: "github-token", count: 3 },
    { type: "jwt", count: 1 },
  ],
  pricing: { source: "https://example.com", checkedOn: "2026-01-01" },
  projects: [
    {
      project: "storefront",
      folder: "C:\\Users\\robin\\acme\\storefront",
      sessions: 2,
      activeMs: 5_400_000,
      lastActiveAt: "2026-01-14T12:08:00.000Z",
      usage: usage(75),
    },
    {
      project: "docs-site",
      folder: "/home/robin/acme/docs-site",
      sessions: 1,
      activeMs: 1_800_000,
      lastActiveAt: "2026-01-14T14:03:00.000Z",
      usage: usage(25),
    },
  ],
  fiveHourWindow: openWindow(),
  week: {
    weeks: [],
    thisWeekUsd: 58,
    daysUsd: [15, 20, 23, 0, 0, 0, 0],
    today: 2,
    averageDayUsd: 14,
    averageByNowUsd: 32,
    pace: 1.8,
  },
  limits: [],
  promptsByWeekdayAndHour: [],
  waste: { highContext: 0, repeatedFailures: 0, longSessions: 0 },
  plugins: [],
  ...more,
});

export const session = (more: Partial<SessionRow> = {}): SessionRow => ({
  id: "session-1",
  title: "Fix the cart total in storefront",
  number: 1,
  running: false,
  project: "storefront",
  repoRoot: null,
  cwd: "/home/robin/acme/storefront",
  startedAt: "2026-01-13T09:05:00.000Z",
  endedAt: "2026-01-13T10:05:00.000Z",
  activeMs: 3_600_000,
  totalActiveMs: 3_600_000,
  partial: false,
  models: ["claude-opus-5-5"],
  prompts: [{ at: "2026-01-13T09:05:00.000Z", words: 5 }],
  toolCalls: 4,
  filesTouched: [],
  errors: [],
  tokens: TOKENS,
  peakContextTokens: 1000,
  valueUsd: 12.5,
  unpricedCalls: 0,
  waste: [],
  ...more,
});

export const step = (more: Partial<ReplayStep> = {}): ReplayStep => ({
  at: "2026-01-13T09:05:00.000Z",
  kind: "prompt",
  title: "",
  tool: null,
  text: "",
  output: null,
  file: null,
  diff: null,
  failed: false,
  call: null,
  fix: null,
  tokens: null,
  ...more,
});

export const replay = (more: Partial<SessionReplay> = {}): SessionReplay => ({
  ...session(),
  spans: [
    [
      Date.parse("2026-01-13T09:05:00.000Z"),
      Date.parse("2026-01-13T10:05:00.000Z"),
    ],
  ],
  steps: [step({ title: "Fix the cart", text: "Fix the cart" })],
  totalSteps: more.steps?.length ?? 1,
  ...more,
});

export const running = (
  more: Partial<RunningSession> = {},
): RunningSession => ({
  id: "session-9",
  number: 9,
  project: "storefront",
  task: "Rename the basket in src/basket.ts",
  contextTokens: 420_000,
  contextFill: 0.42,
  tokens: TOKENS,
  activity: [0, 3, 5],
  startedAt: "2026-01-14T12:32:00.000Z",
  durationMs: 5_700_000,
  lastActiveAt: "2026-01-14T14:07:00.000Z",
  ...more,
});

export const limits = (more: Partial<PlanLimits> = {}): PlanLimits => ({
  coverage: "This PC's Claude Code usage only",
  plan: "pro",
  now: "2026-01-14T14:08:00.000Z",
  since: "2025-12-31T14:08:00.000Z",
  fiveHour: { usualUsd: 40, lowUsd: 31, highUsd: 52, hits: 6 },
  weekly: { usualUsd: null, lowUsd: null, highUsd: null, hits: 0 },
  openWindow: { end: "2026-01-14T16:20:00.000Z", usedUsd: 20 },
  week: { start: "2026-01-12", usedUsd: 58, averageDayUsd: 14, pace: 1.8 },
  windows: [
    { ...openWindow(), limitReached: false },
    {
      start: "2026-01-13T08:00:00.000Z",
      end: "2026-01-13T13:00:00.000Z",
      source: "logged",
      usage: usage(41),
      limitReached: true,
    },
  ],
  ...more,
});

export const config = (more: Partial<ConfigReply> = {}): ConfigReply => ({
  plan: "pro",
  alerts: {
    limitOn: true,
    limitPercent: 80,
    paceOn: true,
    paceMultiple: 2,
    notify: false,
  },
  planPrices: { pro: 20, max: 100, ultra: 200 },
  csrf: "csrf-token",
  ...more,
});

export const secret = (more: Partial<SecretReport> = {}): SecretReport => ({
  type: "aws-key",
  preview: "AKIA••••••••Q7",
  id: "a".repeat(64),
  test: null,
  dismissed: null,
  count: 3,
  sessions: 2,
  firstSeen: "2026-01-10T09:00:00.000Z",
  lastSeen: "2026-01-13T09:00:00.000Z",
  places: ["1", "2", "3", "4"].map((number) => ({
    sessionId: `session-${number}`,
    project: "storefront",
    file: `-home-robin-acme-storefront/session-${number}.jsonl`,
    path: `/home/robin/.claude/projects/-home-robin-acme-storefront/session-${number}.jsonl`,
    step: 1200 + Number(number),
    count: 1,
  })),
  ...more,
});

const reload = (): void => undefined;
export const loaded = <T>(data: T): Loadable<T> => ({
  data,
  failed: false,
  reload,
});
export const LOADING: Loadable<never> = { data: null, failed: false, reload };
export const FAILED: Loadable<never> = { data: null, failed: true, reload };
