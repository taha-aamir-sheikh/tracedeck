// @vitest-environment jsdom
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { budget } from "@tracedeck/core/fixtures";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "./App.js";
import { HIDE_NAMES_HELP } from "./names.js";
import { navigate } from "./router.js";
import {
  config,
  limits,
  replay,
  running,
  secret,
  session,
  step,
  summary,
} from "./testing/data.js";
import { setNarrow, show } from "./testing/render.js";

const SESSIONS = [
  session(),
  session({
    id: "session-2",
    title: "Publish docs site from /home/robin/acme/docs-site/build.sh",
    project: "docs-site",
    startedAt: "2026-01-14T09:05:00.000Z",
    valueUsd: 3,
    running: true,
    errors: [{ at: "2026-01-14T09:06:00.000Z", tool: "Bash" }],
    waste: [{ kind: "repeated-failure", tool: "Bash", failures: 4 }],
  }),
];

let answers: Record<string, unknown>;
let asked: string[];
/** Requests that change the settings, and how the server answers them. */
let sent: RequestInit[];
let putStatus: number;
let stream: EventTarget;

const emit = (name: string, data: unknown): void => {
  act(() => {
    stream.dispatchEvent(
      new MessageEvent(name, { data: JSON.stringify(data) }),
    );
  });
};

// Newer Node versions have their own empty localStorage that hides the page's.
declare const jsdom: { readonly window: Window };

beforeEach(() => {
  vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  navigate("/");
  asked = [];
  putStatus = 204;
  answers = {
    "/api/summary": summary(),
    "/api/projects": summary().projects,
    "/api/limits": limits(),
    "/api/config": config(),
    "/api/secrets": [
      secret(),
      secret({
        id: "f".repeat(64),
        type: "github-token",
        preview: "ghp_••••••••tE",
        places: [],
      }),
    ],
    "/api/sessions": { coverage: "", plan: "pro", sessions: SESSIONS },
    "/api/sessions/session-2": replay({
      ...SESSIONS[1],
      steps: [
        step({
          text: "Publish /home/robin/acme/docs-site/build.sh, not StorefrontPage",
        }),
      ],
    }),
  };
  sent = [];
  vi.stubGlobal("fetch", (path: string, options?: RequestInit) => {
    asked.push(path);
    if (options?.method === "PUT") {
      sent.push(options);
      return Promise.resolve(new Response(null, { status: putStatus }));
    }
    const answer = answers[path.split("?")[0] ?? ""];
    return Promise.resolve(
      answer === undefined
        ? new Response("", { status: 500 })
        : Response.json(answer),
    );
  });
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      static readonly CLOSED = 2;
      readonly readyState = 1;
      constructor() {
        super();
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- the test sends events through it
        stream = this;
      }
      close(): void {
        this.dispatchEvent(new Event("closed"));
      }
    },
  );
  HTMLDialogElement.prototype.close = vi.fn();
});

describe("app", () => {
  test("says so when there are no Claude Code sessions", async () => {
    answers["/api/projects"] = [];
    show(<App />);
    await screen.findByText("No Claude Code sessions found in ~/.claude yet");
  });

  test("reconnects for 10 s, then says TraceDeck stopped and keeps the last numbers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<App />);
      await screen.findByText(/On pace to hit your limit/);
      emit("open", null);
      emit("error", null);
      expect(screen.getByText("Reconnecting")).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(9_000));
      expect(screen.queryByText(/TraceDeck stopped/)).toBeNull();

      await act(() => vi.advanceTimersByTimeAsync(1_000));
      const said = screen.getByText(/to start it again/);
      const banner = within(said.closest<HTMLElement>("[role=alert]") ?? said);
      expect(said.textContent).toBe(
        "TraceDeck stopped. Run tracedeck in your terminal to start it again.",
      );
      banner.getByText(/^Showing data from \d+:\d\d [ap]m$/);
      screen.getByText(/On pace to hit your limit/);
      expect(screen.getByRole("main").className).toBe("stale");

      emit("open", null);
      expect(screen.queryByText(/TraceDeck stopped/)).toBeNull();
      expect(screen.getByRole("main").className).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  test("shows errors in place when the API fails, and recovers", async () => {
    const saved = answers;
    answers = { "/api/projects": saved["/api/projects"] };
    show(<App />);
    expect(await screen.findAllByRole("alert")).toHaveLength(5);
    answers = saved;
    for (const button of screen.getAllByRole("button", { name: "Try again" }))
      fireEvent.click(button);
    await screen.findByText(/On pace to hit your limit/);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("loads again when the server reports a change", async () => {
    show(<App />);
    await screen.findByText(/On pace to hit your limit/);
    answers["/api/summary"] = summary({ fiveHourWindow: null });
    emit("changed", { at: "2026-01-14T14:09:10.000Z" });
    await screen.findByText(/No 5-hour window is open/);
    expect(screen.getByText(/updated \d+:09:10 [ap]m/)).toBeTruthy();
  });

  test("hide names removes every real project name and path from the page", async () => {
    show(<App />);
    emit("running", [running()]);
    await screen.findByText(/On pace to hit your limit/);
    await screen.findByText(/Bash failed 4 times/);
    expect(document.body.innerHTML).toContain("storefront"); // eslint-disable-line no-restricted-syntax -- reads only
    fireEvent.keyDown(document.body, { key: "h" });
    const check = (): void => {
      const html = document.body.innerHTML.toLowerCase(); // eslint-disable-line no-restricted-syntax -- reads only
      for (const name of [
        "storefront",
        "docs-site",
        "docs site",
        "robin",
        "acme",
      ])
        expect(html).not.toContain(name);
      expect(html).toContain("project a");
    };
    check();
    act(() => {
      navigate("/sessions");
    });
    await screen.findByText("2 sessions");
    check();
    act(() => {
      navigate("/sessions/session-2");
    });
    await screen.findByText(
      /Publish …\/Project A\/build.sh, not Project BPage/,
    );
    check();
    const warning =
      "Prompts and code stay visible. Check before you share a screenshot.";
    expect(screen.getByText(warning)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Hide names",
        description: HIDE_NAMES_HELP,
      }),
    );
    expect(screen.queryByText(warning)).toBeNull();
    fireEvent.keyDown(document.body, { key: "h" });
    expect(localStorage.getItem("tracedeck:hide-names")).toBe("1");
  });

  test("every Overview section with a dollar amount says it is at API prices", async () => {
    show(<App />);
    await screen.findByText(/On pace to hit your limit/);
    await screen.findByText(/since Monday/);
    await screen.findByRole("cell", { name: "storefront" });
    const sections = [...document.querySelectorAll("main section")].filter(
      ({ textContent }) => textContent.includes("$"),
    );
    expect(sections.length).toBeGreaterThanOrEqual(4);
    for (const section of sections)
      expect(
        section.textContent,
        section.querySelector("h2")?.textContent,
      ).toContain("API prices");
  });

  test("the filters and the search change what is loaded", async () => {
    show(<App />);
    await screen.findByText(/On pace to hit your limit/);
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Project" }), {
      target: { value: "0" },
    });
    act(() => {
      navigate("/sessions");
    });
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "cart & more" },
    });
    await vi.waitFor(() => {
      expect(asked).toContain(
        "/api/sessions?days=7&project=docs-site&q=cart+%26+more",
      );
    });
  });
});

describe("SessionsPage", () => {
  beforeEach(() => {
    navigate("/sessions");
  });
  const titles = (): (string | null)[] =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map(({ textContent }) => textContent);

  test("sorts by any column", async () => {
    show(<App />);
    await screen.findByText("2 sessions");
    expect(titles()[0]).toContain("Publish");
    fireEvent.click(screen.getByRole("button", { name: "Value" }));
    expect(titles()[0]).toContain("Fix the cart");
    const header = screen.getByRole("columnheader", { name: /^Value/ });
    expect(header.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(screen.getByRole("button", { name: "Value" }));
    expect(titles()[0]).toContain("Publish");
    fireEvent.click(screen.getByRole("button", { name: "Title" }));
    expect(titles()[0]).toContain("Fix the cart");
  });

  test("opens a session when its row is clicked", async () => {
    show(<App />);
    fireEvent.click(await screen.findByText("docs-site", { selector: "td" }));
    expect(location.pathname).toBe("/sessions/session-2");
    await screen.findByRole("heading", { level: 1, name: /Publish docs/ });
  });

  const many = Array.from({ length: 2000 }, (_session, index) =>
    session({
      id: `session-${index}`,
      title: `Title ${String(index).padStart(4, "0")}`,
      startedAt: new Date(Date.UTC(2026, 0, 14) - index * 60_000).toISOString(),
    }),
  );

  test("shows 2,000 sessions in pages of 50, and stays fast", async () => {
    answers["/api/sessions"] = { coverage: "", plan: "pro", sessions: many };
    show(<App />);
    await screen.findByText("2,000 sessions");
    expect(titles()).toHaveLength(50);
    expect(titles()[0]).toContain("Title 0000");
    const button = (name: string) =>
      screen.getByRole<HTMLButtonElement>("button", { name });
    expect(button("Previous").disabled).toBe(true);
    fireEvent.click(button("Next"));
    expect(screen.getByText("51–100 of 2,000")).toBeTruthy();
    expect(titles()[0]).toContain("Title 0050");

    const started = performance.now();
    fireEvent.click(button("Title"));
    fireEvent.click(button("Title"));
    const ms = (performance.now() - started) / 2;
    console.info(`Sorted 2,000 sessions in ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(budget(1000));
    expect(titles()[0]).toContain("Title 1999");
    expect(screen.getByText("1–50 of 2,000")).toBeTruthy();
  });

  test("stacks the sessions on a phone, and still sorts them", async () => {
    setNarrow(true);
    show(<App />);
    await screen.findByText("2 sessions");
    expect(screen.queryByRole("table")).toBeNull();
    const list = (): (string | null)[] =>
      within(screen.getByRole("list", { name: "Sessions" }))
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent);
    expect(list()[1]).toMatch(
      /^Fix the cart total in storefront≈ \$12\.50storefront · Jan 13, .* · 1h 0m activeIdle$/,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Sort by" }), {
      target: { value: "Value" },
    });
    expect(list()[0]).toContain("Fix the cart");
  });

  test("shows loading, empty and error states", async () => {
    answers["/api/sessions"] = { coverage: "", plan: "pro", sessions: [] };
    const { unmount } = show(<App />);
    expect(screen.getByText("Loading the sessions")).toBeTruthy();
    await screen.findByText("No sessions in this period.");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zzz" },
    });
    await screen.findByText(/No session matches this search/);
    unmount();
    delete answers["/api/sessions"];
    show(<App />);
    await screen.findByRole("alert");
  });

  test("shows log text as plain text, never as HTML", async () => {
    const title = '<img src=x onerror="alert(1)"><b>bold</b>';
    const sessions = [session({ title })];
    answers["/api/sessions"] = { coverage: "", plan: "pro", sessions };
    show(<App />);
    await screen.findByText(title);
    expect(document.querySelector("main img, main b")).toBeNull();
  });
});

describe("other pages", () => {
  test("Secret Shield lists each secret in a compact row, with its places on demand", async () => {
    navigate("/shield");
    show(<App />);
    const group = within(
      await screen.findByRole("region", { name: /Need attention/ }),
    );
    const row = within(group.getAllByRole("listitem")[0] ?? document.body);
    expect(row.getByText("AKIA••••••••Q7")).toBeTruthy();
    expect(row.getByText(/rotate it in AWS IAM/)).toBeTruthy();
    expect(row.getByText("seen 3 times")).toBeTruthy();
    expect(
      row.getByRole("link", { name: "Open step" }).getAttribute("href"),
    ).toBe("/sessions/session-1#step-1201");
    expect(row.queryByText(/session-1\.jsonl/)).toBeNull();
    fireEvent.click(row.getByRole("button", { name: "Details" }));
    expect(row.getAllByRole("link", { name: /^Open step / })).toHaveLength(4);
    expect(
      screen.getByRole("link", { name: /Secret Shield/ }).textContent,
    ).toContain("2");
    expect(screen.getByText(/· 2 need attention$/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hide names" }));
    expect(row.getAllByText("…/session-1.jsonl")).toHaveLength(1);
    expect(row.getAllByText("copies the real path").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/robin|storefront/);
  });

  test("Secret Shield groups test values and documentation keys apart, and counts neither", async () => {
    answers["/api/secrets"] = [
      secret(),
      secret({ id: "b".repeat(64), preview: "ASIA••••••••X2" }),
      secret({ id: "c".repeat(64), test: "test-path" }),
      secret({
        id: "d".repeat(64),
        test: "documentation",
        preview: "AKIA••••••••LE",
      }),
      secret({
        id: "e".repeat(64),
        dismissed: { reason: "rotated", at: "2026-01-12T09:00:00.000Z" },
      }),
    ];
    navigate("/shield");
    show(<App />);
    await screen.findByText(
      /2 need attention · 1 looks like a test value · 1 example key · 1 dismissed/,
    );
    expect(
      screen.getByRole("link", { name: /Secret Shield/ }).textContent,
    ).toMatch(/2\s*need attention$/);
    expect(screen.getByText(/Temporary key \(ASIA…\)/)).toBeTruthy();
    for (const name of [
      /Look like test values/,
      /Example keys from documentation, safe/,
      /Dismissed/,
    ]) {
      const toggle = screen.getByRole("button", { name });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(toggle);
    }
    expect(screen.getByText(/Only seen in test folders/)).toBeTruthy();
    expect(screen.getByText(/public documentation prints/)).toBeTruthy();
    expect(screen.getByText(/Dismissed as already rotated on/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  });

  test("Secret Shield folds name-only guesses away, but never a known key", async () => {
    answers["/api/secrets"] = [
      secret({ type: "openai-key", preview: "sk-p••••••••Kq" }),
      secret({ id: "b".repeat(64), type: "secret", preview: "••••••••" }),
      secret({ id: "c".repeat(64), type: "secret", preview: "a7Kq••••••••Yp" }),
    ];
    navigate("/shield");
    show(<App />);
    await screen.findByText(/1 needs attention · 2 found by name only$/);
    expect(
      screen.getByRole("link", { name: /Secret Shield/ }).textContent,
    ).toMatch(/1\s*need attention$/);
    const attention = within(
      screen.getByRole("region", { name: /Need attention/ }),
    );
    expect(attention.getByText("OpenAI key")).toBeTruthy();
    expect(attention.queryByText("Password or token")).toBeNull();
    const maybe = screen.getByRole("button", {
      name: /Maybe: found by name only 2/,
    });
    expect(maybe.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(maybe);
    expect(screen.getAllByText("Password or token")).toHaveLength(2);
  });

  test("Plan and limits shows what was learned and what is missing", async () => {
    navigate("/limits");
    show(<App />);
    const learned = within(
      await screen.findByRole("region", { name: "Learned limits" }),
    );
    expect(await learned.findByText("≈ $40.00")).toBeTruthy();
    expect(
      learned.getByText("median of 6 hits, from ≈ $31.00 to ≈ $52.00"),
    ).toBeTruthy();
    expect(learned.getByText("Not enough data yet")).toBeTruthy();
    const chart = screen.getByRole("img", { name: /Value of 2 windows/ });
    expect(chart.getAttribute("aria-label")).toMatch(
      /Reached their limit: Jan 13, .*: ≈ \$41\.00, limit reached\. The usual limit is ≈ \$40\.00\./,
    );
    expect(screen.getByText(/does not publish them as numbers/)).toBeTruthy();
  });

  test("Plan and limits names a chosen project on the one line that follows it", async () => {
    navigate("/limits");
    show(<App />);
    const line = await screen.findByText(/value at API prices/, {
      selector: "p.multiple",
    });
    expect(line.textContent).toContain("last 30 days ?");
    fireEvent.change(screen.getByRole("combobox", { name: "Project" }), {
      target: { value: "0" },
    });
    expect(line.textContent).toContain("last 30 days, docs-site only ?");
    fireEvent.click(screen.getByRole("button", { name: "Hide names" }));
    expect(line.textContent).not.toContain("docs-site");
  });

  test("changing the plan takes Change, a choice and Save, and sends the CSRF token", async () => {
    navigate("/limits");
    show(<App />);
    await screen.findByText("Pro", { selector: ".plan-line strong" });
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const save = screen.getByRole<HTMLButtonElement>("button", {
      name: "Save",
    });
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Max/ }));
    expect(sent).toEqual([]);
    fireEvent.click(save);
    const { plan, alerts } = config({ plan: "max" });
    await waitFor(() => {
      expect(sent).toEqual([
        {
          method: "PUT",
          headers: { "X-TraceDeck-CSRF": "csrf-token" },
          body: JSON.stringify({ plan, alerts }),
        },
      ]);
    });
  });

  test("says so when saving fails, and shows the old plan again", async () => {
    putStatus = 500;
    navigate("/limits");
    show(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("radio", { name: /Ultra/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/Could not save/);
    screen.getByText("Pro", { selector: ".plan-line strong" });
  });

  test("a new config asks once for the plan, on the overview", async () => {
    answers["/api/config"] = config({ plan: null });
    answers["/api/summary"] = summary({ plan: null });
    show(<App />);
    const card = within(
      await screen.findByRole("region", { name: "Your plan" }),
    );
    expect(card.getByText("Which plan are you on?")).toBeTruthy();
    const badge = screen.getByRole("link", { name: "Choose plan" });
    expect(badge.getAttribute("href")).toBe("/limits");
    fireEvent.click(card.getByRole("radio", { name: /Pro/ }));
    fireEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
  });

  test("a calm note, and no change, when the logs show limits but the plan is API", async () => {
    answers["/api/config"] = config({ plan: "api" });
    navigate("/limits");
    show(<App />);
    await screen.findByText(/which API keys do not have/);
    expect(screen.getByText("API")).toBeTruthy();
    expect(sent).toEqual([]);
  });

  test("an unknown address leads back to the overview", async () => {
    navigate("/nope");
    show(<App />);
    fireEvent.click(await screen.findByRole("link", { name: /Go to the ov/ }));
    expect(location.pathname).toBe("/");
  });
});
