import { describe, expect, test } from "vitest";
import {
  HOUR,
  MINUTE,
  MONDAY,
  OVERNIGHT,
  promptRow,
  replyRow,
  summaryOf,
} from "./fixtures.js";
import { buildSessions, sessionsSince } from "./sessions.js";
import { activeUntil } from "./spans.js";
import { emptySummary, summarize } from "./summary.js";

const noRepo = (): null => null;
const at = (cwd: string) => ({ cwd });

describe("projects", () => {
  test("groups subfolders and differently cased Windows paths by repo", async () => {
    const files = [
      await summaryOf(
        [replyRow("a", MONDAY, "m1", at("C:\\work\\shop\\api"))],
        "s1",
      ),
      await summaryOf(
        [replyRow("b", MONDAY, "m2", at("c:\\work\\shop\\web"))],
        "s2",
      ),
    ];
    const sessions = buildSessions(files, (cwd) =>
      cwd.slice(0, "C:\\work\\shop".length),
    );
    expect(sessions.map((session) => session.project)).toEqual([
      "shop",
      "shop",
    ]);
  });

  test("picks the repo with the most rows, and no repo if most rows had none", async () => {
    const rows = (inRepo: number, outside: number) => [
      ...Array.from({ length: outside }, (_, i) =>
        replyRow(`o${i}`, MONDAY, `o${i}`, at("/home/me")),
      ),
      ...Array.from({ length: inRepo }, (_, i) =>
        replyRow(`i${i}`, MONDAY, `i${i}`, at("/work/shop")),
      ),
    ];
    const repo = (cwd: string) => (cwd === "/work/shop" ? cwd : null);
    const [mostlyRepo] = buildSessions([await summaryOf(rows(3, 1))], repo);
    const [mostlyOutside] = buildSessions([await summaryOf(rows(1, 3))], repo);
    expect(mostlyRepo).toMatchObject({
      project: "shop",
      repoRoot: "/work/shop",
      cwd: "/home/me",
    });
    expect(mostlyOutside).toMatchObject({ project: "me", repoRoot: null });
  });

  test("tells apart two folders with the same name", async () => {
    const files = [
      await summaryOf([replyRow("a", MONDAY, "m1", at("/one/app"))], "s1"),
      await summaryOf([replyRow("b", MONDAY, "m2", at("/two/app"))], "s2"),
    ];
    const names = buildSessions(files, noRepo).map(
      (session) => session.project,
    );
    expect(names).toEqual(["one/app", "two/app"]);
  });

  test("falls back to the log folder's name when no working folder was logged", async () => {
    const log = await summaryOf([
      replyRow("a", MONDAY, "m1", { cwd: undefined }),
    ]);
    const [session] = buildSessions(
      [{ ...log, folder: "C--work-my-app" }],
      noRepo,
    );
    expect(session).toMatchObject({
      project: "work-my-app",
      cwd: null,
      repoRoot: null,
    });
  });
});

describe("sessions", () => {
  test("joins subagent logs without counting their shared time twice", async () => {
    const main = await summaryOf([
      promptRow("a", MONDAY, "hello there"),
      replyRow("b", MONDAY + 4 * MINUTE, "m1"),
      replyRow("c", MONDAY + HOUR, "m2"),
      replyRow("d", MONDAY + HOUR + MINUTE, "m3"),
    ]);
    const subagent = await summaryOf([
      replyRow("e", MONDAY + 2 * MINUTE, "m4"),
      replyRow("f", MONDAY + 5 * MINUTE, "m5"),
    ]);
    const sessions = buildSessions([main, subagent], noRepo);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      startedAt: MONDAY,
      endedAt: MONDAY + HOUR + MINUTE,
      activeMs: 6 * MINUTE,
      models: ["claude-opus-5-5"],
      peakContextTokens: 4310,
      tokens: {
        input: 50,
        output: 100,
        cacheWrite: 1500,
        cacheWrite1h: 1000,
        cacheRead: 20_000,
      },
    });
  });

  test("counts rows copied into a resumed session once", async () => {
    const copied = [
      promptRow("a", MONDAY, "hello"),
      replyRow("b", MONDAY, "m1"),
    ];
    const files = [
      await summaryOf(
        [...copied, replyRow("c", MONDAY + HOUR, "m2")],
        "resumed",
      ),
      await summaryOf(copied, "original"),
    ];
    const sessions = buildSessions(files, noRepo);
    expect(sessions.flatMap((session) => session.calls)).toHaveLength(2);
    expect(sessions.flatMap((session) => session.prompts)).toHaveLength(1);
  });

  test("a night counts as a break, and parallel subagents count once", async () => {
    const morning = MONDAY + 10 * HOUR;
    const files = await Promise.all(
      Object.entries(OVERNIGHT.logs(morning, "/work/shop")).map(
        async ([name, log]) =>
          (
            await summarize(emptySummary(OVERNIGHT.id, "-work-shop", name), [
              log,
            ])
          ).summary,
      ),
    );
    const sessions = buildSessions(files, noRepo);
    expect(sessions).toMatchObject([
      {
        activeMs: OVERNIGHT.totalMs,
        totalActiveMs: OVERNIGHT.totalMs,
        partial: false,
      },
    ]);
    expect(sessionsSince(sessions, MONDAY)).toMatchObject([
      {
        activeMs: OVERNIGHT.periodMs,
        totalActiveMs: OVERNIGHT.totalMs,
        partial: true,
      },
    ]);
    const spans = sessions[0]?.spans ?? [];
    const last = activeUntil(spans, morning + 13 * MINUTE);
    expect(last).toBe(OVERNIGHT.totalMs);
    expect(activeUntil(spans, morning)).toBe(20 * MINUTE);
    expect(activeUntil(spans, 0)).toBe(0);
  });

  test("leaves out logs without any dated row", () => {
    expect(
      buildSessions([emptySummary("s1", "-work", "-work/s1.jsonl")], noRepo),
    ).toEqual([]);
    expect(buildSessions([], noRepo)).toEqual([]);
  });

  test("cuts sessions to a start time and recounts them", async () => {
    const file = await summaryOf([
      promptRow("a", MONDAY, "hello"),
      replyRow("b", MONDAY, "m1"),
      replyRow("c", MONDAY + 2 * HOUR, "m2"),
    ]);
    const sessions = buildSessions([file], noRepo);
    const [recent] = sessionsSince(sessions, MONDAY + HOUR);
    expect(recent).toMatchObject({
      startedAt: MONDAY + 2 * HOUR,
      partial: true,
      prompts: [],
      tokens: { output: 20 },
    });
    expect(sessionsSince(sessions, MONDAY + 3 * HOUR)).toEqual([]);
  });
});
