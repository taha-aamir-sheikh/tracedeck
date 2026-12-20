import { appendFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogStore, startServer } from "@tracedeck/server";
import axe from "axe-core";
import { chromium, type Browser, type Page } from "playwright";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import {
  DEMO_NAMES,
  DEMO_NOW,
  DEMO_SECRET,
  demoPrompt,
  RUNNING_LOG,
  writeDemo,
} from "./demo.js";

const WIDTHS = [400, 720, 1440];
const PAGES = [
  ["/", "Overview"],
  ["/sessions", "Sessions"],
  ["/limits", "Plan and limits"],
  ["/shield", "Secret Shield"],
] as const;
/** `pnpm screenshots` saves them in the repo. Other runs only check that it works. */
const SAVES_SCREENSHOTS = import.meta.env.MODE === "screenshots";

let home: string;
let logs: string;
let server: Awaited<ReturnType<typeof startServer>>;
let browser: Browser;
let page: Page;
let problems: string[];

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-web-"));
  logs = await writeDemo(home);
  const store = await LogStore.open({
    home,
    onProgress: () => undefined,
    warn: () => undefined,
  });
  if (!store) throw new Error("No demo logs");
  server = await startServer({
    store,
    port: 0,
    now: () => DEMO_NOW,
    timeZone: "UTC",
  });
  browser = await chromium.launch();
}, 60_000);

afterAll(async () => {
  await browser.close();
  await server.close();
  await rm(home, { recursive: true, force: true });
});

beforeEach(async () => {
  problems = [];
  const context = await browser.newContext({
    timezoneId: "UTC",
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => {
    if (!request.url().startsWith(`${server.origin}/`))
      problems.push(`External request: ${request.url()}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP violation: ${event.violatedDirective}`);
    });
  });
  page.setDefaultTimeout(5000);
  await page.goto(server.signInUrl);
  await page.getByText(/resets \d+:\d\d pm/).waitFor();
  await page.getByRole("cell", { name: "Running" }).first().waitFor();
});

afterEach(async () => {
  await page.context().close();
  expect(problems, "CSP violations, console errors, external requests").toEqual(
    [],
  );
});

const open = async (path: string, heading: string): Promise<void> => {
  await page.goto(server.origin + path);
  await page.getByRole("heading", { level: 1, name: heading }).waitFor();
  await page.waitForLoadState("load");
  await page.getByText(/Loading/).waitFor({ state: "detached" });
};

describe("dashboard in a real browser", () => {
  test("Overview renders every panel from real server data", async () => {
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
    for (const name of [
      "Current 5-hour window",
      "API-equivalent value",
      "Running now",
      "Worth a look",
      "This week",
      "Projects",
    ])
      expect(await page.getByRole("heading", { name }).isVisible()).toBe(true);
    const text = await page.locator("main").innerText();
    expect(text).toMatch(/limit/);
    expect(text).toMatch(/from \d+ hits/);
    expect(text).toMatch(/your \$100 max plan/i);
    expect(text).toContain("Run the whole test suite again");
    expect(text).not.toContain(DEMO_SECRET);
  });

  test("a new log line reaches the page within 2 seconds", async () => {
    const started = performance.now();
    await appendFile(
      join(logs, ...RUNNING_LOG.split("/")),
      demoPrompt("Rename the basket"),
    );
    await page.getByRole("cell", { name: "Rename the basket" }).waitFor();
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test("keyboard shortcuts work", async () => {
    const { keyboard } = page;
    const search = page.getByRole("searchbox");
    await keyboard.press("/");
    expect(await search.evaluate((field) => field.matches(":focus"))).toBe(
      true,
    );
    await keyboard.type("refunds gh");
    expect(await search.inputValue()).toBe("refunds gh");
    expect(page.url()).toBe(`${server.origin}/`);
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
    expect(await page.content()).toContain("storefront");
    await page.keyboard.press("h");
    for (const [path, heading] of PAGES) {
      await open(path, heading);
      const html = (await page.content()).toLowerCase();
      for (const name of DEMO_NAMES) expect(html, path).not.toContain(name);
      expect(html).not.toContain("payments api");
    }
    await open("/sessions", "Sessions");
    expect(await page.locator("main").innerText()).toContain("Project A");
  });

  test("a session row opens its page, and back returns to the list", async () => {
    await open("/sessions", "Sessions");
    await page.locator("tbody tr").first().click();
    await page.getByText("The step-by-step replay is not built yet").waitFor();
    expect(page.url()).toMatch(/\/sessions\/[\w-]+$/);
    await page.reload();
    await page.getByText("The step-by-step replay is not built yet").waitFor();
    await page.goBack();
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
  });

  test("axe finds no serious or critical accessibility issues", async () => {
    for (const [path, heading] of PAGES) {
      for (const width of [1440, 400]) {
        await page.setViewportSize({ width, height: 1000 });
        await open(path, heading);
        await page.evaluate(axe.source);
        const found = await page.evaluate(async () => {
          const { violations } = await (
            globalThis as unknown as { axe: typeof axe }
          ).axe.run();
          return violations
            .filter(
              ({ impact }) => impact === "serious" || impact === "critical",
            )
            .map(({ id, nodes }) => `${id}: ${nodes[0]?.html ?? ""}`);
        });
        expect(found, `${path} at ${width}`).toEqual([]);
      }
    }
  });

  test.each(WIDTHS)("no horizontal page scroll at %i px", async (width) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, heading] of PAGES) {
      await open(path, heading);
      const extra = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(extra, path).toBeLessThanOrEqual(0);
    }
  });

  test("the menu button opens the pages on a small screen", async () => {
    await page.setViewportSize({ width: 400, height: 900 });
    const link = page.getByRole("link", { name: "Sessions and replay" });
    expect(await link.isVisible()).toBe(false);
    await page.getByRole("button", { name: "Menu" }).click();
    await link.click();
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    expect(await link.isVisible()).toBe(false);
  });

  test("saves screenshots of made-up data only", async () => {
    const folder = SAVES_SCREENSHOTS
      ? join(import.meta.dirname, "../../../../docs/screenshots")
      : join(home, "screenshots");
    await mkdir(folder, { recursive: true });
    for (const width of [1440, 400]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [path, heading] of PAGES.slice(0, 2)) {
        await open(path, heading);
        await page.evaluate(() => document.fonts.ready);
        const name = `${heading.toLowerCase()}-${width}.png`;
        await page.screenshot({ path: join(folder, name), fullPage: true });
        const png = await readFile(join(folder, name));
        expect(png.readUInt32BE(16), name).toBe(width);
      }
    }
  });
}, 60_000);
