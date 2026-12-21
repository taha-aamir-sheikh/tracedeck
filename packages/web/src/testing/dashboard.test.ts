import { appendFile, mkdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { budget } from "@tracedeck/core/fixtures";
import type { SecretReport } from "@tracedeck/server";
import { describe, expect, test } from "vitest";
import { axeIssues, setUpDashboard } from "./browser.js";
import {
  DEMO_NAMES,
  DEMO_REPLAY_ID,
  DEMO_SECRET,
  demoPrompt,
  RUNNING_LOG,
} from "./demo.js";

/** 1536 is a 1920 screen at 125% Windows zoom. */
const WIDTHS = [400, 720, 1280, 1440, 1536, 1920];
const PAGES = [
  ["/", "Overview"],
  ["/sessions", "Sessions"],
  ["/limits", "Plan and limits"],
  ["/shield", "Secret Shield"],
  [`/sessions/${DEMO_REPLAY_ID}#step-11`, "Refunds over $500"],
  ["/no-such-page", "Page not found"],
] as const;
const [, , , , REPLAY] = PAGES;
/** `pnpm screenshots` saves them in the repo. Other runs only check that it works. */
const SAVES_SCREENSHOTS = process.env["npm_lifecycle_event"] === "screenshots";

const dashboard = setUpDashboard();

describe("dashboard in a real browser", () => {
  test("Overview renders every panel from real server data", async () => {
    const { page } = dashboard;
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
    for (const name of [
      "Current 5-hour window",
      "Value at API prices",
      "Running now",
      "Worth a look",
      "This week",
      "Projects",
    ])
      expect(await page.getByRole("heading", { name }).isVisible()).toBe(true);
    const text = await page.locator("main").innerText();
    expect(text).toMatch(/limit/);
    expect(text).toMatch(/from \d+ hits/);
    expect(text).toMatch(/you pay \$100\/month on max/i);
    expect(text).toMatch(/\d+% of your usual limit/);
    expect(text).toContain("Run the whole test suite again");
    expect(text).not.toContain(DEMO_SECRET);
  });

  test("a new log line reaches the page within 2 seconds", async () => {
    const { page, logs } = dashboard;
    const started = performance.now();
    await appendFile(
      join(logs, ...RUNNING_LOG.split("/")),
      demoPrompt("Rename the basket"),
    );
    await page.getByRole("cell", { name: "Rename the basket" }).waitFor();
    expect(performance.now() - started).toBeLessThan(budget(2000));
  });

  test("keyboard shortcuts work", async () => {
    const { page, origin } = dashboard;
    const { keyboard } = page;
    const search = page.getByRole("searchbox");
    await keyboard.press("/");
    expect(await search.evaluate((field) => field.matches(":focus"))).toBe(
      true,
    );
    await keyboard.type("refunds gh");
    // Typing goes to the sessions, which filter at once, and keeps the letters out of shortcuts.
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    expect(await search.inputValue()).toBe("refunds gh");
    expect(page.url()).toBe(`${origin}/sessions`);
    expect(await search.evaluate((field) => field.matches(":focus"))).toBe(
      true,
    );
    await search.fill("refunds");
    await keyboard.press("Enter");
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    await page.getByRole("button", { name: "Clear search" }).waitFor();
    await keyboard.press("Escape");

    await keyboard.press("g");
    await keyboard.press("o");
    await page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
    await keyboard.press("g");
    await keyboard.press("s");
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    await keyboard.press("g");
    await keyboard.press("p");
    await page
      .getByRole("heading", { level: 1, name: "Plan and limits" })
      .waitFor();
    await keyboard.press("g");
    await keyboard.press("x");
    await page
      .getByRole("heading", { level: 1, name: "Secret Shield" })
      .waitFor();

    const hide = page.getByRole("button", { name: "Hide names" });
    await keyboard.press("h");
    expect(await hide.getAttribute("aria-pressed")).toBe("true");
    await keyboard.press("h");
    expect(await hide.getAttribute("aria-pressed")).toBe("false");

    await keyboard.press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await dialog.waitFor();
    await keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });

  test("hide names removes every real name and is remembered", async () => {
    const { page, open } = dashboard;
    expect(await page.content()).toContain("storefront");
    await page.keyboard.press("h");
    for (const [path, heading] of PAGES) {
      await open(path, path === REPLAY[0] ? /^Session \d+$/ : heading);
      const html = (await page.content()).toLowerCase();
      const title = (await page.title()).toLowerCase();
      for (const name of DEMO_NAMES) {
        expect(html, path).not.toContain(name);
        expect(title, path).not.toContain(name);
      }
      expect(html, path).not.toContain("payments api");
      // Session titles come from prompts, so they stand for real work. Replay steps still show prompts.
      if (path !== REPLAY[0])
        for (const title of ["make the image gallery", "explain how refunds"])
          expect(html, path).not.toContain(title);
    }
    await open("/sessions", "Sessions");
    const list = await page.locator("main").innerText();
    expect(list).toContain("Project A");
    expect(list).toMatch(/Session \d+/);
  });

  test("a session row opens its page, and back returns to the list", async () => {
    const { page, open } = dashboard;
    await open("/sessions", "Sessions");
    await page.locator("tbody tr").first().click();
    const step = page.getByRole("heading", { name: "Step 1 of" });
    await step.waitFor();
    expect(page.url()).toMatch(/\/sessions\/[\w-]+$/);
    await page.reload();
    await step.waitFor();
    await page.goBack();
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
  });

  test("axe finds no accessibility issues, with names shown or hidden", async () => {
    const { page, open } = dashboard;
    for (const hidden of [false, true]) {
      if (hidden) await page.keyboard.press("h");
      for (const [path, heading] of PAGES) {
        for (const width of [1440, 400]) {
          await page.setViewportSize({ width, height: 1000 });
          await open(path, hidden && path === REPLAY[0] ? /^Session/ : heading);
          expect(await axeIssues(page), `${path} at ${width}`).toEqual([]);
        }
      }
    }
    await page.keyboard.press("h");
  });

  test.each(WIDTHS)(
    "no horizontal page scroll or cut-off columns at %i px",
    async (width) => {
      const { page, open } = dashboard;
      await page.setViewportSize({ width, height: 900 });
      for (const [path, heading] of PAGES) {
        await open(path, heading);
        const tooWide = await page.evaluate((isPhone) => {
          // Larger screens may scroll a wide table inside its own panel.
          const boxes = isPhone
            ? [...document.querySelectorAll("main *, main")].filter((box) =>
                /auto|scroll/.test(getComputedStyle(box).overflowX),
              )
            : [];
          return [document.documentElement, ...boxes]
            .filter((box) => box.scrollWidth > box.clientWidth)
            .map((box) => `${box.tagName} ${box.className}`);
        }, width === 400);
        expect(tooWide, path).toEqual([]);
      }
    },
  );

  test("the menu button opens the pages on a small screen", async () => {
    const { page } = dashboard;
    await page.setViewportSize({ width: 400, height: 900 });
    const link = page.getByRole("link", { name: "Sessions and replay" });
    expect(await link.isVisible()).toBe(false);
    await page.getByRole("button", { name: "Menu" }).click();
    await link.click();
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    expect(await link.isVisible()).toBe(false);
  });

  test("saves screenshots of made-up data only", async () => {
    const { page, open, home } = dashboard;
    const folder = SAVES_SCREENSHOTS
      ? join(import.meta.dirname, "../../../../docs/screenshots")
      : join(home, "screenshots");
    await mkdir(folder, { recursive: true });
    // The real path holds the name of whoever takes the pictures.
    await page.route("**/api/secrets*", async (route) => {
      const response = await route.fetch();
      const reports = (await response.json()) as SecretReport[];
      const json = reports.map((report) => ({
        ...report,
        places: report.places.map((place) => ({
          ...place,
          path: `/home/robin/.claude/projects/${place.file}`,
        })),
      }));
      await route.fulfill({ response, json });
    });
    const save = async (name: string, width: number): Promise<void> => {
      await page.evaluate(() => document.fonts.ready);
      expect(await page.locator("body").innerText()).not.toContain(
        basename(home),
      );
      const file = join(folder, `${name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
      const png = await readFile(file);
      expect(png.readUInt32BE(16), name).toBe(width);
    };
    for (const width of [1440, 400]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, [path, heading]] of [
        ["overview", PAGES[0]],
        ["sessions", PAGES[1]],
        ["limits", PAGES[2]],
        ["secrets", PAGES[3]],
        ["replay", REPLAY],
      ] as const) {
        await open(path, heading);
        await save(name, width);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.keyboard.press("h");
    await open("/", "Overview");
    await save("overview-hidden", 1440);
  });
}, 60_000);
