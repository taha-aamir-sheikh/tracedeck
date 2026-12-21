// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, test, vi } from "vitest";
import type { Loadable } from "../api.js";
import {
  FAILED,
  loaded,
  LOADING,
  NO_USAGE,
  openWindow,
  running,
  session,
  summary,
} from "../testing/data.js";
import { setNarrow, show } from "../testing/render.js";
import { headline } from "./headline.js";
import { ProjectsPanel } from "./ProjectsPanel.js";
import { RunningPanel } from "./RunningPanel.js";
import { ValuePanel } from "./ValuePanel.js";
import { WeekPanel } from "./WeekPanel.js";
import { WindowPanel } from "./WindowPanel.js";
import { WorthPanel } from "./WorthPanel.js";

const list = (...sessions: ReturnType<typeof session>[]) =>
  loaded({ coverage: "", plan: "pro", sessions });
const mainText = (): string => document.body.textContent;

const PANELS: readonly (readonly [
  string,
  (state: Loadable<never>) => ReactNode,
])[] = [
  ["WindowPanel", (state) => <WindowPanel state={state} />],
  ["ValuePanel", (state) => <ValuePanel state={state} range="30" />],
  ["WorthPanel", (state) => <WorthPanel state={state} />],
  ["WeekPanel", (state) => <WeekPanel state={state} />],
  ["ProjectsPanel", (state) => <ProjectsPanel state={state} />],
];

describe("every panel that loads data", () => {
  test.each(PANELS)("%s shows a loading state", (_name, panel) => {
    show(panel(LOADING));
    expect(screen.getByRole("status").textContent).toMatch(/^Loading /);
  });

  test.each(PANELS)("%s shows an error with a retry", (_name, panel) => {
    const reload = vi.fn();
    show(panel({ ...FAILED, reload }));
    expect(screen.getByRole("alert").textContent).toContain("Could not load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("WindowPanel", () => {
  test("shows the forecast, the timeline and the learned limit", () => {
    show(<WindowPanel state={loaded(summary())} />);
    expect(mainText()).toMatch(/On pace to hit your limit at \d+:48 [ap]m/);
    expect(mainText()).toContain("32 min before reset");
    // The share of the limit comes first, dollars only on a quiet line.
    expect(mainText()).toMatch(
      /\d+% of your usual limit≈ \$[\d.]+ at API prices/,
    );
    expect(mainText()).toMatch(/Usual limit.*≈ \$40\.00from 6 hits/);
    expect(mainText()).toMatch(/Burn rate.*≈ \$12\.00\/h/);
    expect(screen.getAllByText("What is this?").length).toBe(3);
    const chart = screen.getByRole("img");
    expect(chart.querySelector(".used")?.getAttribute("width")).toMatch(
      /^56(\.0+\d*)?%$/,
    );
    expect(chart.querySelector(".projection")?.getAttribute("x2")).toMatch(
      /^89\.3/,
    );
  });

  test("is empty when no window is open", () => {
    show(<WindowPanel state={loaded(summary({ fiveHourWindow: null }))} />);
    expect(mainText()).toContain("No 5-hour window is open");
  });

  test.each([
    ["pro", {}, /^On pace .* 32 min before reset$/],
    ["pro", { projectedLimitAt: null }, /^Comfortably within your usual/],
    ["pro", { usualLimitUsd: 15 }, /^Past your usual limit/],
    [
      "pro",
      { limitReachedAt: "2026-01-14T13:00:00.000Z" },
      /^Limit reached at .*, resets at /,
    ],
    ["pro", { usualLimitUsd: null }, /^No limit hit yet/],
    ["ultra", { usualLimitUsd: null }, /^No 5-hour limit seen/],
    ["api", { usualLimitUsd: null }, /^Pay per use/],
  ])("headline on %s with %j", (plan, forecast, expected) => {
    expect(headline(openWindow(forecast), plan)).toMatch(expected);
  });
});

describe("ValuePanel", () => {
  test("compares the estimated value with the plan's price", () => {
    show(<ValuePanel state={loaded(summary())} range="7" />);
    expect(mainText()).toContain("≈ $94.00");
    expect(mainText()).toContain(
      "You pay $20/month on Pro · ≈ 4.7× value (vs 7 days of the plan)",
    );
    expect(mainText()).toContain("Value at API prices");
    expect(mainText()).toContain("Estimated from API list prices");
  });

  test("names no plan price when paying per use", () => {
    const api = { plan: "api", planPriceUsd: null, planMultiple: null };
    show(<ValuePanel state={loaded(summary(api))} range="30" />);
    expect(mainText()).toContain("Estimated cost");
    expect(mainText()).not.toContain("You pay");
  });

  test("is empty without usage", () => {
    const totals = { ...summary().totals, usage: NO_USAGE };
    show(<ValuePanel state={loaded(summary({ totals }))} range="today" />);
    expect(mainText()).toContain("No usage in this period");
  });
});

describe("RunningPanel", () => {
  test("lists running sessions with a link to each replay", () => {
    const sessions = [
      running(),
      running({ id: "b", project: "docs-site", contextFill: null, task: null }),
    ];
    show(<RunningPanel project={null} />, { running: sessions });
    const [, first, second] = screen.getAllByRole("row");
    expect(first?.textContent).toContain("Rename the basket");
    expect(first?.textContent).toContain("42%");
    expect(first?.textContent).toContain("1h 35m");
    expect(second?.textContent).toContain("No prompt yet");
    expect(second?.textContent).toContain("Unknown");
    const link = screen.getAllByRole("link", { name: "Open replay" })[0];
    expect(link?.getAttribute("href")).toBe("/sessions/session-9");
  });

  test("stacks each session on a phone", () => {
    setNarrow(true);
    show(<RunningPanel project={null} />, { running: [running()] });
    expect(screen.queryByRole("table")).toBeNull();
    const item = screen.getByRole("listitem");
    expect(item.textContent).toMatch(
      /^Rename the basket in src\/basket.ts42%storefront · \d+:32 [ap]m · 1h 35m Running$/,
    );
    expect(within(item).getByRole("link").getAttribute("href")).toBe(
      "/sessions/session-9",
    );
  });

  test("shows only the chosen project", () => {
    show(<RunningPanel project="docs-site" />, { running: [running()] });
    expect(mainText()).toContain("No session was active");
  });

  test("shows loading, empty and lost states", () => {
    const { unmount } = show(<RunningPanel project={null} />, {
      running: null,
    });
    expect(screen.getByRole("status").textContent).toContain("Loading");
    unmount();
    const empty = show(<RunningPanel project={null} />);
    expect(mainText()).toContain("No session was active in the last 2 minutes");
    empty.unmount();
    const lost = show(<RunningPanel project={null} />, {
      status: "reconnecting",
      running: null,
    });
    expect(screen.getByRole("alert").textContent).toContain("connect again");
    lost.unmount();
    // The banner over the page says it, so the panel keeps the last list or stays quiet.
    const stopped = show(<RunningPanel project={null} />, {
      status: "stopped",
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mainText()).toContain("No session was active");
    stopped.unmount();
    show(<RunningPanel project={null} />, { status: "stopped", running: null });
    expect(mainText()).toContain("Not known while TraceDeck is stopped");
  });
});

describe("WorthPanel", () => {
  test("says what happened and offers one action each", () => {
    show(
      <WorthPanel
        state={list(
          session({
            waste: [
              { kind: "high-context", peakShare: 0.92, calls: 4 },
              { kind: "repeated-failure", tool: "Bash", failures: 5 },
              { kind: "repeated-failure", tool: "Edit", failures: 3 },
              { kind: "long-session", activeMs: 22_200_000 },
            ],
          }),
        )}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map(({ textContent }) => textContent)).toEqual([
      "“Fix the cart total in storefront” in storefront filled 92% of its context window.Copy /compact",
      "Bash failed 5 times in a row during “Fix the cart total in storefront” in storefront.Open replay",
      "“Fix the cart total in storefront” in storefront ran for 6h 10m of active time.Copy /clear",
    ]);
  });

  test("copies the command", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const waste = [{ kind: "high-context", peakShare: 0.8, calls: 1 }] as const;
    show(<WorthPanel state={list(session({ waste }))} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy /compact" }));
    await screen.findByRole("button", { name: "Copied" });
    expect(writeText).toHaveBeenCalledWith("/compact");
  });

  test("shortens long titles to 40 characters", () => {
    const title = `${"Move the price formatter ".repeat(4)}end`;
    const waste = [{ kind: "high-context", peakShare: 0.8, calls: 1 }] as const;
    show(<WorthPanel state={list(session({ title, waste }))} />);
    const quoted = /“(.*)”/.exec(mainText())?.[1] ?? "";
    expect(quoted).toBe("Move the price formatter Move the price…");
    expect(quoted.length).toBeLessThanOrEqual(40);
  });

  test.each([null, ""])("never quotes an empty title (%j)", (title) => {
    const waste = [
      { kind: "repeated-failure", tool: "Bash", failures: 4 },
    ] as const;
    show(<WorthPanel state={list(session({ title, waste }))} />);
    expect(mainText()).toContain("during “Untitled session · Jan 13” in");
    expect(mainText()).not.toContain("“”");
  });

  test("is empty when nothing stands out", () => {
    show(<WorthPanel state={list(session())} />);
    expect(mainText()).toContain("No full contexts");
  });
});

describe("WeekPanel", () => {
  test("shows each day, the usual day and the pace", () => {
    show(<WeekPanel state={loaded(summary())} />);
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toBe(
      "Value per day: Mon ≈ $15.00, Tue ≈ $20.00, Wed ≈ $23.00. A usual day is ≈ $14.00.",
    );
    expect(chart.querySelector(".average")).not.toBeNull();
    expect(mainText()).toContain("≈ 1.8× usual pace");
  });

  test("shows no average before one full week, and is empty without usage", () => {
    const { week } = summary();
    const first = { ...week, averageDayUsd: null, pace: null };
    const { unmount } = show(
      <WeekPanel state={loaded(summary({ week: first }))} />,
    );
    expect(document.querySelector(".average")).toBeNull();
    expect(mainText()).toContain("shows after one full week");
    unmount();
    const none = { ...first, thisWeekUsd: 0 };
    show(<WeekPanel state={loaded(summary({ week: none }))} />);
    expect(mainText()).toContain("No usage this week");
  });
});

describe("ProjectsPanel", () => {
  test("shows each project's share of the value", () => {
    show(<ProjectsPanel state={loaded(summary())} />);
    const row = screen.getByRole("row", { name: /storefront/ });
    expect(
      within(row)
        .getAllByRole("cell")
        .map(({ textContent }) => textContent),
    ).toEqual([
      "storefront",
      "2h ago",
      "2",
      "1h 30m",
      "250K",
      "75%",
      "≈ $75.00",
    ]);
    expect(within(row).getByText("2h ago").getAttribute("title")).toMatch(
      /^Jan 14, /,
    );
  });

  test("sorts by last active on demand, and by value first", () => {
    show(<ProjectsPanel state={loaded(summary())} />);
    const names = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
    expect(names()).toEqual(["storefront", "docs-site"]);
    const lastActive = screen.getByRole("button", { name: "Last active" });
    fireEvent.click(lastActive);
    expect(names()).toEqual(["docs-site", "storefront"]);
    expect(lastActive.closest("th")?.getAttribute("aria-sort")).toBe(
      "descending",
    );
    fireEvent.click(lastActive);
    expect(names()).toEqual(["storefront", "docs-site"]);
  });

  test("stacks each project on a phone", () => {
    setNarrow(true);
    show(<ProjectsPanel state={loaded(summary())} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getAllByRole("listitem")[0]?.textContent).toBe(
      "storefront≈ $75.00active 2h ago · 2 sessions · 1h 30m · 250K output tokens75%",
    );
  });

  test("starts with 10 projects and can show all", () => {
    const [project] = summary().projects;
    const projects = Array.from({ length: 12 }, (_project, index) => ({
      ...(project as NonNullable<typeof project>),
      project: `p${index}`,
    }));
    show(<ProjectsPanel state={loaded(summary({ projects }))} />);
    expect(screen.getAllByRole("row")).toHaveLength(11);
    fireEvent.click(screen.getByRole("button", { name: /Show all 12/ }));
    expect(screen.getAllByRole("row")).toHaveLength(13);
  });

  test("is empty without usage", () => {
    show(<ProjectsPanel state={loaded(summary({ projects: [] }))} />);
    expect(mainText()).toContain("No usage in this period");
  });
});
