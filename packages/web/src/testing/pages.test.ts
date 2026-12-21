import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SECRETS } from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import { setUpDashboard } from "./browser.js";
import { DEMO_NAMES, DEMO_SECRET } from "./demo.js";

const dashboard = setUpDashboard();

const multiple = (text: string): number =>
  Number(/≈ ([\d.,]+)×/.exec(text)?.[1]?.replace(",", ""));

/** Follows a link of the menu, so the page is not loaded again. */
const follow = async (name: string, heading: string): Promise<void> => {
  const { page } = dashboard;
  await page.getByRole("link", { name }).click();
  await page.getByRole("heading", { level: 1, name: heading }).waitFor();
};

/** Change, a choice and Save, all by keyboard. */
async function changePlan(name: string): Promise<void> {
  const { page } = dashboard;
  await page.getByRole("button", { name: "Change" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("radio", { name }).focus();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "Save" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Change" }).waitFor();
}

const savedConfig = async (): Promise<unknown> =>
  JSON.parse(
    await readFile(join(dashboard.home, ".tracedeck", "config.json"), "utf8"),
  );

/** Clicks a button that downloads a file, and gives its name and text. */
async function downloadBy(button: string): Promise<[string, string]> {
  const { page } = dashboard;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button, exact: true }).click(),
  ]);
  return [
    download.suggestedFilename(),
    await readFile(await download.path(), "utf8"),
  ];
}

/** The dollars and the hit count of a learned limit, as a page shows them. */
const limitShown = async (label: string): Promise<[string, string]> => {
  const text = await dashboard.page
    .locator("dl > div", { hasText: label })
    .first()
    .innerText();
  return [
    /\$[\d.,]+/.exec(text)?.[0] ?? "",
    /(\d+) hits?/.exec(text)?.[1] ?? "",
  ];
};

describe("the new pages in a real browser", () => {
  test("the overview and the plan page show the same learned limit", async () => {
    const { open } = dashboard;
    await open("/", "Overview");
    const onOverview = await limitShown("Usual limit");
    await open("/limits", "Plan and limits");
    expect(onOverview[0]).not.toBe("");
    expect(await limitShown("Usual 5-hour limit")).toEqual(onOverview);
  });

  test("a plan change updates the value multiples on every page at once", async () => {
    const { page } = dashboard;
    const shown = page.locator("p.multiple");
    const onMax = multiple(await shown.innerText());
    await follow("Plan and limits", "Plan and limits");
    expect(multiple(await shown.innerText())).toBe(onMax);
    expect(await page.locator(".plan-line").textContent()).toMatch(
      /^Plan: Max · \$100 a month · Change$/,
    );

    await changePlan("Pro");
    await page.locator(".top-bar .chip", { hasText: "pro" }).waitFor();
    const onPro = multiple(await shown.innerText());
    expect(onPro / onMax).toBeCloseTo(5, 0);
    expect(await savedConfig()).toMatchObject({ plan: "pro" });

    await follow("Overview", "Overview");
    expect(multiple(await shown.innerText())).toBe(onPro);
    expect(await shown.innerText()).toMatch(/you pay \$20\/month on pro/i);

    // The badge in the top bar leads to the plan.
    await page.locator(".top-bar .chip").click();
    await page
      .getByRole("heading", { level: 1, name: "Plan and limits" })
      .waitFor();
    await changePlan("Max");
    await page.locator(".top-bar .chip", { hasText: "max" }).waitFor();
    expect(multiple(await shown.innerText())).toBe(onMax);
  });

  test("learned limits come from the logs, and an alert shows on every page", async () => {
    const { page, open } = dashboard;
    await open("/limits", "Plan and limits");
    const learned = page.getByRole("region", { name: "Learned limits" });
    expect(await learned.innerText()).toMatch(
      /median of \d+ hits, from ≈ \$[\d.]+ to ≈ \$[\d.]+[\s\S]*median of 1 hit/,
    );
    const chart = page.getByRole("img", { name: /Value of \d+ windows/ });
    expect(await chart.locator("circle").count()).toBeGreaterThan(0);

    const banner = page.locator(".alerts");
    const isWarned = banner.getByText(/5-hour window is at ≈ \d+%/);
    expect(await isWarned.count()).toBe(0);
    await page.getByLabel("Share of the usual limit").selectOption("50");
    await isWarned.waitFor();
    await follow("Sessions and replay", "Sessions");
    expect(await isWarned.isVisible()).toBe(true);
    expect(await savedConfig()).toMatchObject({
      alerts: { limitPercent: 50 },
    });
    await banner.getByRole("link", { name: "Change alerts" }).first().click();
    await page.getByLabel("Share of the usual limit").selectOption("80");
    await isWarned.waitFor({ state: "detached" });
  });

  test("Secret Shield shows masked previews only, and its links open the step with the secret", async () => {
    const { page, open } = dashboard;
    await open("/shield", "Secret Shield");
    const html = await page.content();
    for (const { secret } of SECRETS) expect(html).not.toContain(secret);
    expect(html).not.toContain(DEMO_SECRET);
    for (const [name, preview, chip] of [
      ["AWS key", /^AKIA•{8}\S{2}$/u, "[hidden: aws-key]"],
      ["Stripe key", /^sk_l•{8}\S{2}$/u, "[hidden: stripe-key]"],
      ["GitHub token", /^ghp_•{8}\S{2}$/u, "[hidden: github-token]"],
      ["Password in a link", /^•{8}$/u, "[hidden: url-password]"],
    ] as const) {
      await open("/shield", "Secret Shield");
      const row = page
        .locator(".secret-row")
        .filter({ has: page.getByText(name, { exact: true }) })
        .filter({ has: page.getByText(preview) })
        .first();
      const link = row.getByRole("link", { name: "Open step" });
      const number = /step-(\d+)$/.exec(
        (await link.getAttribute("href")) ?? "",
      )?.[1];
      await link.click();
      const step = page.getByRole("region", { name: "Selected step" });
      await step
        .getByRole("heading", {
          name: `Step ${Number(number).toLocaleString("en-US")} of`,
        })
        .waitFor();
      expect(await step.innerText(), name).toContain(chip);
      expect(page.url()).toMatch(new RegExp(`#step-${number}$`));
    }
  });

  test("Copy path gives the log file, which stays out of the page while names are hidden", async () => {
    const { page, open, logs } = dashboard;
    await page.keyboard.press("h");
    await open("/shield", "Secret Shield");
    const html = (await page.content()).toLowerCase();
    for (const name of DEMO_NAMES) expect(html).not.toContain(name);
    const row = page.locator(".secret-row").first();
    await row.getByRole("button", { name: "Details" }).click();
    const details = row.locator(".secret-details");
    await details.getByText("copies the real path").first().waitFor();
    await details.getByRole("button", { name: "Copy path" }).first().click();
    await page.getByRole("button", { name: "Copied" }).waitFor();
    const path = await page.evaluate(() => navigator.clipboard.readText());
    expect(path.startsWith(logs)).toBe(true);
    expect((await readFile(path, "utf8")).length).toBeGreaterThan(0);
  });

  test("exports hold the filtered list, without secrets and with names hidden when asked", async () => {
    const { page, open } = dashboard;
    await open("/sessions", "Sessions");
    const [name, all] = await downloadBy("Export CSV");
    expect(name).toBe("tracedeck-sessions.csv");
    expect(all).toContain("storefront");
    expect(all).toContain("[hidden:github-token]");
    expect(all).not.toContain(DEMO_SECRET);

    const search = page.getByRole("searchbox");
    await search.fill("image gallery");
    await page.getByText(/^\d+ sessions$/).waitFor();
    await page
      .getByRole("cell", { name: "Add a retry" })
      .first()
      .waitFor({ state: "detached" });
    const [, json] = await downloadBy("Export JSON");
    const found = JSON.parse(json) as { title: string }[];
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map(({ title }) => title))).toEqual(
      new Set(["Make the image gallery work with a keyboard"]),
    );

    await search.fill("");
    await page.getByRole("cell", { name: "Add a retry" }).first().waitFor();
    await page.getByRole("button", { name: "Hide names" }).click();
    const [, hidden] = await downloadBy("Export CSV");
    expect(hidden).toContain("Project A");
    expect(hidden).toMatch(/,Session \d+,/);
    for (const real of DEMO_NAMES)
      expect(hidden.toLowerCase()).not.toContain(real);
    await page.getByRole("button", { name: "Hide names" }).click();
    const box = page.getByRole("checkbox", { name: "Hide names in export" });
    expect(await box.isChecked()).toBe(false);
    await box.check();
    const [, chosen] = await downloadBy("Export JSON");
    for (const real of DEMO_NAMES)
      expect(chosen.toLowerCase()).not.toContain(real);
    expect(await page.locator("main").innerText()).toContain("storefront");

    const [dailyName, daily] = await downloadBy("Daily usage CSV");
    expect(dailyName).toBe("tracedeck-daily-usage.csv");
    expect(daily).toMatch(/^date,sessions,prompts,replies,/);
    expect(daily.split("\r\n").length).toBeGreaterThan(20);
  });
}, 30_000);
