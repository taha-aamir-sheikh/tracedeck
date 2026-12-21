import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { build } from "vite";
import { afterAll, beforeAll, expect, test } from "vitest";
import { axeIssues } from "./browser.js";

const WEB = join(import.meta.dirname, "../..");
const OUT = resolve(WEB, "../../demo-dist");
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** `pnpm screenshots` saves pictures of the demo for the README. */
const SAVES_SCREENSHOTS = process.env["npm_lifecycle_event"] === "screenshots";

const picture = async (page: Page, name: string): Promise<void> => {
  if (!SAVES_SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(WEB, "../../docs/screenshots", `demo-${name}.png`),
  });
};

let server: Server;
let origin: string;
let browser: Browser;

/** Serves the demo as GitHub Pages does: from a folder, with 404.html for unknown paths. */
const serve = () =>
  createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://demo").pathname;
    const inside = path.startsWith("/tracedeck/")
      ? resolve(OUT, `.${decodeURIComponent(path.slice(10))}`)
      : "";
    const file = inside.startsWith(OUT + sep)
      ? inside
      : join(OUT, "index.html");
    readFile(path.endsWith("/") ? join(OUT, "index.html") : file).then(
      (body) => {
        response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "" });
        response.end(body);
      },
      () =>
        readFile(join(OUT, "404.html")).then((body) => {
          response.writeHead(404, { "Content-Type": "text/html" });
          response.end(body);
        }),
    );
  });

beforeAll(async () => {
  await build({
    configFile: join(WEB, "vite.demo.config.js"),
    root: WEB,
    logLevel: "warn",
  });
  server = serve().listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser.close();
  server.close();
});

test(
  "the demo runs on its own files only, and says it shows demo data",
  { timeout: 60_000 },
  async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const problems: string[] = [];
    page.on("request", (request) => {
      if (!request.url().startsWith(`${origin}/tracedeck/`))
        problems.push(`Outside request: ${request.url()}`);
    });
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));

    const heading = (name: string | RegExp) =>
      page.getByRole("heading", { level: 1, name }).waitFor();
    await page.goto(`${origin}/tracedeck/`);
    await heading("Overview");
    await page.getByText("Demo data.").waitFor();
    expect(await page.locator(".live").innerText()).toContain("Demo data");
    await page.getByText(/resets \d+:\d\d pm/).waitFor();
    expect(await axeIssues(page)).toEqual([]);
    await picture(page, "overview");

    await page.getByRole("link", { name: "Sessions and replay" }).click();
    await heading("Sessions");
    await page.getByRole("button", { name: "7d" }).click();
    await page.getByRole("searchbox").fill("refunds over");
    await page.keyboard.press("Enter");
    await page.locator("tbody tr").first().click();
    await page.getByRole("heading", { name: /^Step 1 of/ }).waitFor();
    expect(new URL(page.url()).pathname).toMatch(/^\/tracedeck\/sessions\//);
    await picture(page, "replay");

    await page.getByRole("link", { name: "Plan and limits" }).click();
    await heading("Plan and limits");
    await page.getByRole("link", { name: "Secret Shield" }).click();
    await heading("Secret Shield");
    expect(await page.locator("main").innerText()).toMatch(/need attention/);
    await picture(page, "shield");

    expect(problems).toEqual([]);

    // A link into the demo works, as GitHub Pages answers it with 404.html.
    await page.goto(`${origin}/tracedeck/limits`);
    await heading("Plan and limits");
    expect(problems.filter((text) => !/status of 404/.test(text))).toEqual([]);
    await page.close();
  },
);
