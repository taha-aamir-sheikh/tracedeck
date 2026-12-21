import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { OVERNIGHT } from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import { setUpDashboard } from "./browser.js";
import {
  DEMO_DOCS_KEY,
  DEMO_REPLAY_ID,
  DEMO_TEMPORARY_KEY,
  DEMO_TEST_FILE_KEY,
  DEMO_TEST_VALUE,
} from "./demo.js";

const dashboard = setUpDashboard();

/** Every log file and its hash, to show that nothing in them changes. */
async function hashesOf(folder: string): Promise<Record<string, string>> {
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  const hashes: Record<string, string> = {};
  for (const file of files.filter((entry) => entry.isFile())) {
    const path = join(file.parentPath, file.name);
    hashes[path] = createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  }
  return hashes;
}

const REPLAY = `/sessions/${DEMO_REPLAY_ID}`;

const tooltip = () => dashboard.page.locator(".tip-text:visible");

describe("fixes from the user test, in a real browser", () => {
  test("the sidebar and the column names stay in sight while scrolling", async () => {
    const { page, open } = dashboard;
    await page.setViewportSize({ width: 1440, height: 700 });
    await open("/", "Overview");
    await page.mouse.wheel(0, 5000);
    await page.waitForFunction(() => scrollY > 300);
    const bar = await page.locator(".top-bar").boundingBox();
    const nav = await page.locator("nav.nav").boundingBox();
    const promise = await page.locator(".promise").boundingBox();
    if (!bar || !nav || !promise) throw new Error("Nothing is shown");
    expect(nav.y).toBeCloseTo(bar.y + bar.height, 0);
    expect(promise.y + promise.height).toBeLessThanOrEqual(700);

    await open("/sessions", "Sessions");
    const table = page.getByRole("region", { name: "Sessions" });
    await table.evaluate((box) => {
      box.scrollTop = 600;
    });
    const head = await page.locator("thead th").first().boundingBox();
    const panel = await table.boundingBox();
    if (!head || !panel) throw new Error("Nothing is shown");
    expect(head.y).toBeCloseTo(panel.y + 1, 0);
  });

  test("active time is the same in the list, replay, timeline and export", async () => {
    const { page, open } = dashboard;
    await open("/sessions", "Sessions");
    // It is the oldest, so not on the first page.
    await page.getByRole("searchbox").fill("invoices");
    const row = page.getByRole("row", { name: new RegExp(OVERNIGHT.title) });
    expect(await row.innerText()).toMatch(/\b13m\s*partial\b/);
    await row.getByText("partial").focus();
    expect(await tooltip().innerText()).toBe(
      "33m active in total · 13m in the last 30 days",
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export JSON", exact: true }).click(),
    ]);
    const rows = JSON.parse(
      await readFile(await download.path(), "utf8"),
    ) as Record<string, unknown>[];
    expect(rows.find(({ id }) => id === OVERNIGHT.id)).toMatchObject({
      active_in_period: 13,
      active_total: 33,
    });

    await row.getByRole("link").click();
    await page
      .getByRole("heading", { level: 1, name: OVERNIGHT.title })
      .waitFor();
    const facts = await page.locator(".replay-header .facts").innerText();
    expect(facts).toMatch(/Active[\s\S]*?\n33m\s*13m in the last 30 days\n/);
    expect(await page.locator(".scrubber-end").innerText()).toContain(
      "33:00 active",
    );
  });

  test("empty sessions are hidden until asked for, and have a title", async () => {
    const { page, open } = dashboard;
    await open("/sessions", "Sessions");
    const status = page.locator(".title-row [role=status]");
    const before = Number.parseInt(await status.innerText(), 10);
    expect(await page.getByText(/^Untitled session · /).count()).toBe(0);
    // By keyboard only.
    await page.getByRole("button", { name: "Show 1 empty session" }).focus();
    await page.keyboard.press("Enter");
    const hide = page.getByRole("button", { name: "Hide 1 empty session" });
    expect(await hide.evaluate((button) => button.matches(":focus"))).toBe(
      true,
    );
    expect(Number.parseInt(await status.innerText(), 10)).toBe(before + 1);
    expect(await page.getByText(/^Untitled session · \w+ \d+$/).count()).toBe(
      1,
    );
    expect(await page.locator("main").innerText()).not.toContain('""');
  });

  test.each([1280, 1440, 1920])(
    "the timeline never covers the speed buttons at %i px",
    async (width) => {
      const { page, open } = dashboard;
      await page.setViewportSize({ width, height: 1000 });
      await open(REPLAY, "Refunds over $500");
      const fastest = await page
        .getByRole("button", { name: "4x" })
        .boundingBox();
      const track = await page.locator(".scrubber-track").boundingBox();
      if (!fastest || !track) throw new Error("Nothing is shown");
      expect(fastest.x + fastest.width).toBeLessThanOrEqual(track.x);
    },
  );

  test("the timeline tells about a step on hover and on focus, and follows the keys", async () => {
    const { page, open } = dashboard;
    await open(REPLAY, "Refunds over $500");
    const track = page.locator(".scrubber-track");
    const box = await track.boundingBox();
    if (!box) throw new Error("Nothing is shown");
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    expect(await tooltip().innerText()).toMatch(/^Step 1 · 0:00 · prompt · /);
    await page.mouse.move(0, 0);
    expect(await tooltip().count()).toBe(0);

    const slider = page.getByRole("slider", {
      name: "Position in the session",
    });
    await slider.focus();
    await page.keyboard.press("Home");
    expect(await tooltip().innerText()).toMatch(/^Step 1 · /);
    await page.keyboard.press("ArrowRight");
    expect(await tooltip().innerText()).toMatch(/^Step 2 · /);
    await page.keyboard.press("End");
    const last = await slider.getAttribute("max");
    expect(await tooltip().innerText()).toMatch(new RegExp(`^Step ${last} · `));
    await page.waitForURL(new RegExp(`#step-${last}$`));
  });

  test("cut-off titles show in full on hover and on keyboard focus", async () => {
    const { page, open } = dashboard;
    await page.setViewportSize({ width: 1280, height: 900 });
    await open("/sessions", "Sessions");
    const link = page
      .getByRole("link", { name: /^Update src\/checkout\.ts/ })
      .first();
    const full = await link.innerText();
    await link.hover();
    expect(await tooltip().innerText()).toBe(full);
    await page.mouse.move(0, 0);
    await link.focus();
    expect(await tooltip().innerText()).toBe(full);
  });

  test("Secret Shield: calm groups, and dismiss and undo by keyboard without touching the logs", async () => {
    const { page, open, logs, home } = dashboard;
    await open("/shield", "Secret Shield");
    const status = page.locator(".title-row [role=status]");
    expect(await status.innerText()).toMatch(
      /^All time · \d+ need attention · 1 found by name only · 1 looks like a test value · 1 example key$/,
    );
    const attention = Number(
      /(\d+) need attention/.exec(await status.innerText())?.[1],
    );
    const navCount = page.getByRole("link", { name: /Secret Shield/ });
    expect(await navCount.innerText()).toContain(String(attention));
    const html = await page.content();
    for (const key of [
      DEMO_TEMPORARY_KEY,
      DEMO_DOCS_KEY,
      DEMO_TEST_FILE_KEY,
      DEMO_TEST_VALUE,
    ])
      expect(html).not.toContain(key);

    const row = page
      .locator(".secret-row")
      .filter({ has: page.getByText(/^ASIA•+/) });
    expect(await row.innerText()).toContain("Temporary key (ASIA…)");
    const before = await hashesOf(logs);

    await row.locator("summary").focus();
    await page.keyboard.press("Enter");
    await row.getByRole("button", { name: "Already rotated" }).focus();
    await page.keyboard.press("Enter");
    await status.getByText("1 dismissed").waitFor();
    expect(await navCount.innerText()).toContain(String(attention - 1));
    const saved = await readFile(
      join(home, ".tracedeck", "dismissed.json"),
      "utf8",
    );
    for (const part of [
      DEMO_TEMPORARY_KEY,
      DEMO_TEMPORARY_KEY.slice(0, 4),
      DEMO_TEMPORARY_KEY.slice(-2),
    ])
      expect(saved).not.toContain(part);
    expect(await hashesOf(logs)).toEqual(before);

    const dismissed = page.getByRole("button", { name: /^Dismissed/ });
    await dismissed.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Undo" }).focus();
    await page.keyboard.press("Enter");
    await status.getByText("1 dismissed").waitFor({ state: "detached" });
    expect(await navCount.innerText()).toContain(String(attention));
    expect(await hashesOf(logs)).toEqual(before);
  });

  test("the footer shows version 0.1.0", async () => {
    expect(await dashboard.page.locator(".version").innerText()).toBe(
      "TraceDeck 0.1.0",
    );
  });
}, 60_000);
