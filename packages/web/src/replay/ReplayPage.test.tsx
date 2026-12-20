// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { replay, step } from "../testing/data.js";
import { show } from "../testing/render.js";
import { ReplayPage } from "./ReplayPage.js";

const CART = "/home/robin/acme/storefront/src/cart.ts";
const patch = Array.from({ length: 100 }, (_line, index) => `+line ${index}`);
const STEPS = [
  step({ title: "Fix the cart", text: "Fix the cart\nplease" }),
  step({ kind: "read", title: "Grep total", text: "pattern: total" }),
  step({ kind: "read", title: CART, file: CART }),
  step({ kind: "run", title: "pnpm test", text: "pnpm test", failed: true }),
  step({ kind: "error", title: "Bash failed: boom", call: 4, fix: 7 }),
  step({
    kind: "edit",
    title: CART,
    file: CART,
    diff: {
      added: 100,
      removed: 0,
      hunks: [{ oldStart: 7, newStart: 7, lines: patch }],
      hiddenLines: 50,
    },
  }),
  step({
    kind: "run",
    title: "pnpm test",
    text: "pnpm test",
    output: { head: "first", hiddenLines: 1200, tail: "last" },
  }),
  step({ kind: "tool", title: "Task Check it", text: "prompt: Check it" }),
  step({ kind: "reply", title: "Done", text: "Done [hidden:jwt]" }),
];

let answer: (path: string) => Promise<Response>;
const page = async (): Promise<void> => {
  show(<ReplayPage id="session-1" />);
  await screen.findByRole("heading", { level: 1 });
};
const inspector = () => screen.getByRole("region", { name: "Selected step" });
const text = (): string => inspector().textContent;
const timeline = (): (string | null)[] =>
  within(screen.getByRole("region", { name: "Steps" }))
    .queryAllByRole("listitem")
    .map(({ textContent }) => textContent);
const click = (name: string | RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const press = (key: string): void => {
  fireEvent.keyDown(document.body, { key });
};

beforeEach(() => {
  history.replaceState(null, "", "/sessions/session-1");
  answer = () => Promise.resolve(Response.json(replay({ steps: STEPS })));
  vi.stubGlobal("fetch", (path: string) => answer(path));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ReplayPage", () => {
  test("shows a loading state, then the session", async () => {
    show(<ReplayPage id="session-1" />);
    expect(screen.getByRole("status").textContent).toBe("Loading this session");
    await screen.findByRole("heading", { level: 1, name: /Fix the cart/ });
    expect(timeline()).toEqual([
      "0:00promptFix the cart",
      "0:00read2 files and searches",
      "0:00runpnpm test",
      "0:00errorBash failed: boom",
      "0:00editsrc/cart.ts",
      "0:00runpnpm test",
      "0:00toolTask Check it",
      "0:00replyDone",
    ]);
    expect(text()).toContain("Fix the cart\nplease");
  });

  test("shows an error with a retry, and says when a session is unknown", async () => {
    answer = () => Promise.resolve(new Response("", { status: 500 }));
    const { unmount } = show(<ReplayPage id="session-1" />);
    await screen.findByRole("alert");
    answer = () => Promise.resolve(new Response("", { status: 404 }));
    click("Try again");
    await screen.findByText("This session is not in the logs.");
    unmount();
  });

  test("says when a session has no steps", async () => {
    answer = () => Promise.resolve(Response.json(replay({ steps: [] })));
    await page();
    expect(screen.getByText(/has no steps to replay/)).toBeTruthy();
    press("j");
    press("e");
    press(" ");
  });

  test("shows the first and last lines of an output", async () => {
    await page();
    click("Jump to first error");
    fireEvent.click(
      within(inspector()).getByRole("button", { name: /step 4/ }),
    );
    expect(text()).toContain("This call failed or was denied");
    fireEvent.click(
      within(inspector()).getByRole("button", { name: /step 5/ }),
    );
    fireEvent.click(
      within(inspector()).getByRole("button", { name: /step 7/ }),
    );
    expect(text()).toContain("first… 1,200 lines hiddenlast");
  });

  test("shows a long diff in parts, with line numbers", async () => {
    await page();
    click(/editsrc\/cart.ts/);
    const lines = () => inspector().querySelectorAll(".diff .line");
    expect(lines()).toHaveLength(40);
    expect(text()).toContain("7+line 0");
    click("Show 60 more lines");
    expect(lines()).toHaveLength(100);
    expect(text()).toContain("… 50 more lines are too many to show");
  });

  test("filters by kind and by file", async () => {
    await page();
    click("Errors");
    expect(timeline()).toEqual(["0:00errorBash failed: boom"]);
    click(/^src\/cart.ts/);
    expect(timeline()).toEqual(["0:00readsrc/cart.ts", "0:00editsrc/cart.ts"]);
    click(/Stop showing only/);
    expect(timeline()).toHaveLength(8);
    press("f");
    expect(document.activeElement?.textContent).toBe("All");
  });

  test("a link to a step that is filtered out shows all steps again", async () => {
    await page();
    click("Errors");
    press("j");
    expect(text()).toContain("Step 5 of 9");
    fireEvent.click(
      within(inspector()).getByRole("button", { name: /step 7/ }),
    );
    expect(text()).toContain("Step 7 of 9");
    expect(timeline()).toHaveLength(8);
  });

  test("plays at each speed, stops at the end and starts again", async () => {
    await page();
    vi.useFakeTimers();
    const wait = (ms: number): void => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    };
    click("Play");
    wait(990);
    expect(text()).toContain("Step 1 of 9");
    wait(20);
    expect(text()).toContain("Step 2 of 9");
    click("4x");
    wait(260);
    expect(text()).toContain("Step 4 of 9");
    for (let tick = 0; tick < 6; tick += 1) wait(260);
    expect(text()).toContain("Step 9 of 9");
    press(" ");
    expect(text()).toContain("Step 1 of 9");
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  test("the scrubber opens a step, and the address follows", async () => {
    await page();
    const scrubber = screen.getByRole("slider");
    fireEvent.change(scrubber, { target: { value: "9" } });
    expect(text()).toContain("Step 9 of 9");
    expect(scrubber.getAttribute("aria-valuetext")).toBe(
      "Step 9 of 9, reply at 0:00",
    );
    expect(within(inspector()).getByText("[hidden: jwt]").className).toBe(
      "secret",
    );
    await vi.waitFor(() => {
      expect(location.hash).toBe("#step-9");
    });
  });

  test.each([
    ["#step-6", 6],
    ["#step-999", 9],
    ["#step-0", 1],
    ["#step-x", 1],
  ])("the address %s opens step %i", async (hash, number) => {
    history.replaceState(null, "", `/sessions/session-1${hash}`);
    await page();
    expect(text()).toContain(`Step ${number} of 9`);
  });
});

describe("a long session", () => {
  const FIRST = STEPS.slice(0, 3);
  const isStart = (path: string): boolean => path.endsWith("?part=start");
  let sendRest: () => void;

  beforeEach(() => {
    const rest = new Promise<Response>((resolve) => {
      sendRest = () => {
        resolve(Response.json(replay({ steps: STEPS })));
      };
    });
    answer = (path) =>
      isStart(path)
        ? Promise.resolve(
            Response.json(replay({ steps: FIRST, totalSteps: STEPS.length })),
          )
        : rest;
  });

  test("shows its first steps at once, then the filters and scrubber of all steps", async () => {
    show(<ReplayPage id="session-1" />);
    await screen.findByText(`Loading all ${STEPS.length} steps`);
    // Two reads in a row share a line.
    expect(document.querySelectorAll(".step")).toHaveLength(2);
    const errors = screen.getByRole<HTMLButtonElement>("button", {
      name: "Errors",
    });
    expect(errors.disabled).toBe(true);
    expect(screen.queryByRole("slider")).toBeNull();
    const second = document.querySelectorAll(".step")[1];
    if (second) fireEvent.click(second);
    sendRest();
    const slider = await screen.findByRole<HTMLInputElement>("slider");
    expect(slider.max).toBe(String(STEPS.length));
    // The step that was opened meanwhile stays open.
    expect(slider.value).toBe("2");
    expect(errors.disabled).toBe(false);
  });

  test("a link to a later step waits for it", async () => {
    history.replaceState(null, "", `#step-${STEPS.length}`);
    show(<ReplayPage id="session-1" />);
    await screen.findByText("Loading this step");
    expect(location.hash).toBe(`#step-${STEPS.length}`);
    sendRest();
    await screen.findByRole("heading", {
      name: `Step ${STEPS.length} of ${STEPS.length}`,
    });
  });
});
