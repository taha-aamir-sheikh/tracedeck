import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogStore, startServer } from "@tracedeck/server";
import axe from "axe-core";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vitest";
import { DEMO_NOW, writeDemo } from "./demo.js";

export interface Dashboard {
  /** The browser page of the current test. */
  readonly page: Page;
  readonly origin: string;
  /** A temporary home folder with made-up logs. */
  readonly home: string;
  readonly logs: string;
  /** Opens a path and waits until it has loaded. */
  readonly open: (path: string, heading: string | RegExp) => Promise<void>;
}

/** Every axe violation on the page as it is now, of any impact. */
export async function axeIssues(page: Page): Promise<string[]> {
  await page.evaluate(axe.source);
  return page.evaluate(async () => {
    const { violations } = await (
      globalThis as unknown as { axe: typeof axe }
    ).axe.run();
    return violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html ?? ""}`);
  });
}

/**
 * Serves made-up logs from the real server and opens them in a real browser. Every test also
 * fails on a blocked or outside request and on any message in the browser's console.
 */
export function setUpDashboard(
  addLogs: (logs: string) => Promise<void> = () => Promise.resolve(),
): Dashboard {
  let home: string;
  let logs: string;
  let server: Awaited<ReturnType<typeof startServer>>;
  let browser: Browser;
  let page: Page;
  let problems: string[];

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "tracedeck-web-"));
    logs = await writeDemo(home);
    await addLogs(logs);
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
      permissions: ["clipboard-read", "clipboard-write"],
    });
    page = await context.newPage();
    page.on("console", (message) => {
      // The page for an unknown address comes with a 404 on purpose; its files must not.
      const isPageNotFound =
        message.location().url === page.url() &&
        message.text().includes("status of 404");
      if (
        (message.type() === "error" || message.type() === "warning") &&
        !isPageNotFound
      )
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
    // Under the 30 s test timeout, so a missing element is named; a slow runner can need over 5 s for a page.
    page.setDefaultTimeout(20_000);
    await page.goto(server.newSignInUrl());
    await page.getByText(/resets \d+:\d\d pm/).waitFor();
    await page.getByRole("cell", { name: "Running" }).first().waitFor();
  });

  afterEach(async () => {
    await page.context().close();
    expect(
      problems,
      "CSP violations, console errors, external requests",
    ).toEqual([]);
  });

  return {
    get page() {
      return page;
    },
    get origin() {
      return server.origin;
    },
    get home() {
      return home;
    },
    get logs() {
      return logs;
    },
    open: async (path, heading) => {
      await page.goto(server.origin + path);
      await page.getByRole("heading", { level: 1, name: heading }).waitFor();
      await page.waitForLoadState("load");
      await page
        .getByText(/Loading/)
        .first()
        .waitFor({ state: "detached" });
    },
  };
}
