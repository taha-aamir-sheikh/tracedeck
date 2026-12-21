import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { axeIssues, setUpDashboard } from "./browser.js";
import { DEMO_REPLAY_ID } from "./demo.js";

/** `pnpm screenshots` saves them in the repo. Other runs only check that it works. */
const SAVES_SCREENSHOTS = process.env["npm_lifecycle_event"] === "screenshots";

const dashboard = setUpDashboard();

/** Each state for review has no axe issue, and a picture of made-up data. */
async function review(name: string, page: Page = dashboard.page) {
  expect(await axeIssues(page), name).toEqual([]);
  const folder = SAVES_SCREENSHOTS
    ? join(import.meta.dirname, "../../../../docs/screenshots/review")
    : join(dashboard.home, "review");
  await mkdir(folder, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(folder, `${name}.png`) });
}

test(
  "every state for review has no axe issue",
  { timeout: 60_000 },
  async () => {
    const { page, open, origin } = dashboard;
    await page.setViewportSize({ width: 1440, height: 900 });

    await open("/", "Overview");
    await review("overview");

    await open("/sessions", "Sessions");
    await page
      .getByRole("region", { name: "Sessions table" })
      .evaluate((box) => {
        box.scrollTop = 400;
      });
    await review("sessions-scrolled");
    await page.getByRole("searchbox").fill("invoices");
    await page.getByText("partial").first().focus();
    await page.locator(".tip-text:visible").waitFor();
    await review("sessions-partial");

    await open(`/sessions/${DEMO_REPLAY_ID}`, /./);
    const track = page.locator(".scrubber-track");
    const box = await track.boundingBox();
    if (!box) throw new Error("No timeline");
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
    await page.locator(".scrubber-tip").waitFor();
    await review("replay-timeline-tooltip");

    await page.keyboard.press("h");
    await open("/shield", "Secret Shield");
    await review("shield-hidden-names");
    await page.keyboard.press("h");

    await open("/limits", "Plan and limits");
    await page.getByRole("button", { name: "Change" }).click();
    await page.getByRole("radio", { name: "API" }).check();
    await page.getByRole("button", { name: "Save" }).click();
    await page.locator(".mismatch").waitFor();
    await review("plan-api-mismatch");

    // An answer without content ends the live connection as a stopped server does.
    await page.route("**/api/live", (route) => route.fulfill({ status: 204 }));
    await open("/", "Overview");
    await page.getByText("TraceDeck stopped.").waitFor();
    await review("stopped");

    const stranger = await page.context().browser()?.newContext();
    if (!stranger) throw new Error("No browser");
    const blocked = await stranger.newPage();
    await blocked.goto(origin);
    await blocked.getByText(/needs the sign-in link/).waitFor();
    await review("blocked", blocked);
    await stranger.close();
  },
);
