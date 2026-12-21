#!/usr/bin/env node
// Records the launch walkthrough of the demo site, on its made-up data only: sharp frames from
// Chrome's screencast, a drawn cursor and captions, then an MP4 and a GIF made with ffmpeg.
//
//   pnpm demo:build
//   node scripts/demo-video/record.mjs <output folder>
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { overlay } from "./overlay.mjs";

const ROOT = join(import.meta.dirname, "..", "..");
const SITE = join(ROOT, "demo-dist");
const BASE = "/tracedeck/";
const OUT = resolve(process.argv[2] ?? join(ROOT, ".demo-video"));
const { chromium } = createRequire(
  join(ROOT, "packages", "web", "package.json"),
)("playwright");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** Serves the built demo as GitHub Pages does, and nothing outside its folder. */
function serveSite() {
  return createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    const inside = path.startsWith(BASE) ? path.slice(BASE.length) : "";
    const file = resolve(SITE, inside || "index.html");
    const isInside = file.startsWith(SITE + sep);
    try {
      if (!isInside) throw new Error("outside");
      const body = await readFile(file);
      response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "" });
      response.end(body);
    } catch {
      response.writeHead(404, { "Content-Type": TYPES[".html"] });
      response.end(await readFile(join(SITE, "404.html")));
    }
  });
}

/** Saves every frame Chrome paints, with its time, so a still page costs nothing. */
async function startFrames(page, folder) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const writes = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(folder, `${String(frames.length).padStart(5, "0")}.jpg`);
    frames.push({ file, at: metadata.timestamp });
    writes.push(writeFile(file, Buffer.from(data, "base64")));
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 95,
    maxWidth: 1920,
    maxHeight: 1080,
  });
  return async () => {
    // Chrome sends nothing while the page is still, so the last frame lasts until now.
    const end = Date.now() / 1000;
    await cdp.send("Page.stopScreencast");
    await Promise.all(writes);
    return { frames, end };
  };
}

/** The cursor glides with an ease in and out, as a hand on a mouse does. */
function pointer(page) {
  let at = { x: 1100, y: 580 };
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const moveTo = async (x, y, ms = 800) => {
    const from = at;
    const start = performance.now();
    for (let t = 0; t < 1;) {
      t = Math.min(1, (performance.now() - start) / ms);
      const e = ease(t);
      await page.mouse.move(
        from.x + (x - from.x) * e,
        from.y + (y - from.y) * e,
      );
      await sleep(8);
    }
    at = { x, y };
  };
  const centerOf = async (locator, dx = 0.5, dy = 0.5) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`Not on screen: ${locator}`);
    return [box.x + box.width * dx, box.y + box.height * dy];
  };
  return {
    moveTo,
    hover: async (locator, ms, dx, dy) => {
      const [x, y] = await centerOf(locator, dx, dy);
      await moveTo(x, y, ms);
    },
    click: async (locator, ms) => {
      const [x, y] = await centerOf(locator);
      await moveTo(x, y, ms);
      await sleep(120);
      await page.mouse.down();
      await sleep(90);
      await page.mouse.up();
    },
  };
}

async function walkthrough(page) {
  const { moveTo, hover, click } = pointer(page);
  const caption = (text) =>
    page.evaluate((line) => window.demoCaption(line), text);
  const heading = (name) =>
    page.getByRole("heading", { level: 1, name }).waitFor();
  const nav = (name) => page.getByRole("link", { name, exact: true });

  // 1. The 5-hour window.
  await caption("See how close you are to your 5-hour limit");
  await sleep(600);
  await hover(page.locator(".headline").first(), 1100, 0.3);
  await sleep(700);
  await hover(page.locator(".big-number").first(), 900, 0.8);
  await sleep(1500);

  // 2. Sessions and a replay.
  await caption("Replay any session step by step");
  await click(nav("Sessions and replay"), 900);
  await heading("Sessions");
  await sleep(800);
  await click(
    page.getByRole("cell", { name: /^Refunds over \$500/ }).first(),
    1000,
  );
  await page.getByRole("heading", { name: /^Step 1 of/ }).waitFor();
  await sleep(700);
  const track = page.locator(".scrubber-track");
  await hover(track, 1000, 0.25, 0.5);
  await page.locator(".scrubber-tip").waitFor();
  await hover(track, 1600, 0.62, 0.5);
  await sleep(700);
  await moveTo(900, 430, 700);
  for (let step = 0; step < 3; step += 1) {
    await page.keyboard.press("j");
    await sleep(650);
  }
  await sleep(300);

  // 3. Learned limits.
  await caption("Learn your usual limits from your own logs");
  await click(nav("Plan and limits"), 900);
  await heading("Plan and limits");
  await sleep(700);
  await hover(
    page.getByRole("img", { name: /Value of \d+ windows/ }),
    1100,
    0.45,
    0.45,
  );
  await sleep(700);
  await hover(
    page.getByRole("region", { name: "Learned limits" }),
    900,
    0.3,
    0.35,
  );
  await sleep(1200);

  // 4. Secret Shield.
  await caption("Find keys that leaked into your logs");
  await click(nav(/^Secret Shield/), 900);
  await heading("Secret Shield");
  await sleep(600);
  await hover(page.locator(".title-row .status-line"), 1000, 0.4);
  await sleep(900);
  await page.evaluate(() => window.scrollTo({ top: 460, behavior: "smooth" }));
  await sleep(1000);
  await click(
    page.getByRole("button", { name: /^Look like test values/ }),
    900,
  );
  await sleep(1100);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await sleep(800);

  // 5. Hide names.
  await caption("Hide names before you share a screenshot");
  await click(nav("Overview"), 900);
  await heading("Overview");
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(700);
  await click(page.getByRole("button", { name: "Hide names" }), 1000);
  await sleep(700);
  await hover(page.locator("main table").first(), 1100, 0.2, 0.55);
  await sleep(1300);

  // 6. The end.
  await caption("100% local. Read-only.");
  await moveTo(1280, 700, 900);
  await sleep(900);
  await page.evaluate(() => window.demoEndCard());
  await sleep(2600);
}

/** Each frame lasts until the next one; the last one holds the end card. */
async function toVideo({ frames, end }, folder, file) {
  const lines = frames.flatMap(({ file: frame }, index) => {
    const next = frames[index + 1]?.at ?? end;
    return [
      `file '${frame.replaceAll("\\", "/")}'`,
      `duration ${(next - frames[index].at).toFixed(4)}`,
    ];
  });
  const list = join(folder, "frames.txt");
  await writeFile(
    list,
    [...lines, `file '${frames.at(-1).file.replaceAll("\\", "/")}'`].join("\n"),
  );
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-vf",
    "fps=30,scale=1920:1080:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "17",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-color_range",
    "tv",
    "-tune",
    "animation",
    "-movflags",
    "+faststart",
    // The repeated last file would otherwise add its own extra hold.
    "-t",
    (end - frames[0].at).toFixed(3),
    file,
  ]);
}

function toGif(video, file, seconds) {
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    ...(seconds ? ["-t", String(seconds)] : []),
    "-i",
    video,
    "-vf",
    "fps=12,scale=1200:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
    file,
  ]);
}

const server = serveSite().listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const origin = `http://127.0.0.1:${server.address().port}`;
const frames = await mkdtemp(join(tmpdir(), "tracedeck-video-"));
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    // The 1440 px layout, which fills the frame, drawn as 1920 x 1080 pixels.
    viewport: { width: 1440, height: 810 },
    deviceScaleFactor: 4 / 3,
    // Only for the drawn cursor and captions; the site itself is the built demo.
    bypassCSP: true,
  });
  const page = await context.newPage();
  const outside = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(origin)) outside.push(request.url());
  });
  await page.addInitScript(overlay);
  await page.goto(origin + BASE);
  await page.getByRole("heading", { level: 1, name: "Overview" }).waitFor();
  await page
    .getByText(/resets \d+:\d\d/)
    .first()
    .waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(1100, 580);
  await sleep(500);
  const stop = await startFrames(page, frames);
  await walkthrough(page);
  const saved = await stop();
  if (outside.length > 0) throw new Error(`Outside requests: ${outside}`);
  await mkdir(OUT, { recursive: true });
  const video = join(OUT, "tracedeck-demo.mp4");
  await toVideo(saved, frames, video);
  const gif = join(OUT, "tracedeck-demo.gif");
  toGif(video, gif, Number(process.env["GIF_SECONDS"] ?? 0));
  for (const file of [video, gif])
    console.log(`${file}: ${((await stat(file)).size / 1e6).toFixed(1)} MB`);
  console.log(
    `${saved.frames.length} frames over ${(saved.end - saved.frames[0].at).toFixed(1)} s`,
  );
} finally {
  await browser.close();
  server.close();
  await rm(frames, { recursive: true, force: true });
}
