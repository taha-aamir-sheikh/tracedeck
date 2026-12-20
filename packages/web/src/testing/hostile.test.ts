import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MINUTE, rowsHolding, SECRETS, toLog } from "@tracedeck/core/fixtures";
import { CONTROLS, MARKUP, MISLEADING } from "@tracedeck/core/hostile";
import { expect, test } from "vitest";
import { setUpDashboard } from "./browser.js";
import { DEMO_NOW } from "./demo.js";

const LOOK_ALIKE = "src/pаyments"; // The first "а" is Cyrillic.
const TEXTS = [
  ...MARKUP,
  ...CONTROLS,
  ...MISLEADING,
  LOOK_ALIKE,
  ...SECRETS.map(({ text }) => text),
];

const dashboard = setUpDashboard(async (logs) => {
  const folder = join(logs, "-hostile");
  await mkdir(folder);
  for (const [index, text] of TEXTS.entries()) {
    const at = DEMO_NOW - (index + 2) * MINUTE;
    const rows = rowsHolding(text, at).map((row) => ({
      ...row,
      uuid: `${index}-${String(row["uuid"])}`,
    }));
    await writeFile(join(folder, `hostile-${index}.jsonl`), toLog(rows));
  }
});

/** Fails if a text was taken as code, or if a secret or a hidden character is on the page. */
async function checkPage(where: string): Promise<void> {
  const { page } = dashboard;
  const { text, attacked, strange } = await page.evaluate(() => ({
    text: document.body.innerText,
    attacked: "__attacked" in globalThis,
    strange: document.querySelectorAll(
      "script:not([src]), iframe, img, base, object, embed, [onerror], [onload], [srcdoc], a[href^='javascript'], a[href^='http']",
    ).length,
  }));
  const html = await page.content();
  expect(attacked, where).toBe(false);
  expect(strange, where).toBe(0);
  expect(text, where).not.toMatch(
    /[^\P{Cc}\r\n\t]|[\u202A-\u202E\u2060-\u2069\u200B]/u,
  );
  for (const { name, secret } of SECRETS)
    for (const line of secret.split("\n")) {
      if (line.startsWith("-----")) continue;
      expect(html.includes(line), `${name} on ${where}`).toBe(false);
    }
}

test(
  "hostile text is plain text on every list page",
  { timeout: 60_000 },
  async () => {
    const { page, open } = dashboard;
    for (const [path, heading] of [
      ["/", "Overview"],
      ["/sessions", "Sessions"],
      ["/limits", "Plan and limits"],
      ["/shield", "Secret Shield"],
    ] as const) {
      await open(path, heading);
      const showAll = page.getByRole("button", { name: /^Show all/ });
      while ((await showAll.count()) > 0) await showAll.first().click();
      await checkPage(path);
      await page.keyboard.press("h");
      await checkPage(`${path} with hidden names`);
      await page.keyboard.press("h");
    }
  },
);

test(
  "hostile text is plain text in every replay",
  { timeout: 300_000 },
  async () => {
    const { page, origin } = dashboard;
    for (const [index, text] of TEXTS.entries()) {
      await page.goto(`${origin}/sessions/hostile-${index}`);
      await page.getByRole("heading", { name: /Step 1 of/ }).waitFor();
      const steps = page.locator("button.step");
      expect(await steps.count(), text).toBeGreaterThan(2);
      for (const step of await steps.all()) await step.click();
      await checkPage(`the replay of ${JSON.stringify(text)}`);
    }
  },
);

test("hidden characters and look-alike letters are marked", async () => {
  const { page, origin } = dashboard;
  const visit = async (text: string): Promise<string> => {
    await page.goto(`${origin}/sessions/hostile-${TEXTS.indexOf(text)}`);
    await page.getByRole("heading", { name: /Step 1 of/ }).waitFor();
    return page.locator("main").innerText();
  };
  expect(await visit("photo\u202Egpj.exe")).toContain("photo[U+202E]gpj.exe");
  expect(await visit(LOOK_ALIKE)).toContain("look-alike letters");
  expect(await visit("constructor")).not.toContain("look-alike letters");
});

test("no other page can show the dashboard in a frame", async () => {
  const { page, origin } = dashboard;
  const context = await page.context().browser()?.newContext();
  if (!context) throw new Error("No browser");
  await context.addCookies(await page.context().cookies());
  const other = await context.newPage();
  // Any page with another origin will do. This one answers without the network.
  await other.route("http://other.example/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<iframe src="${origin}/sessions"></iframe>`,
    }),
  );
  await other.goto("http://other.example/");
  await expect
    .poll(() => other.frames()[1]?.url())
    .toBe("chrome-error://chromewebdata/");
  await context.close();
});

test("the sign-in token is nowhere in the browser afterwards", async () => {
  const { page, open, origin } = dashboard;
  const sent: string[] = [];
  page.on("request", (request) => {
    sent.push(request.url(), request.headers()["referer"] ?? "");
  });
  await open("/sessions", "Sessions");
  await page.goBack();
  const seen = await page.evaluate(() => [
    location.href,
    document.referrer,
    document.cookie,
    JSON.stringify(history.state),
    JSON.stringify([localStorage, sessionStorage].map(Object.entries)),
  ]);
  seen.push(await page.content());
  for (const text of [...sent, ...seen])
    expect(text).not.toMatch(/[0-9a-f]{64}/);
  expect(page.url().startsWith(origin)).toBe(true);
  const [cookie, ...others] = await page.context().cookies();
  expect(others).toEqual([]);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict" });
  expect(cookie?.expires).toBe(-1);
});
