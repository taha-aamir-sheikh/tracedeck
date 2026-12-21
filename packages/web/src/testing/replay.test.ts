import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  HOUR,
  promptRow,
  replyRow,
  resultRow,
  SECRETS,
  toLog,
  toolRow,
  type Row,
  budget,
} from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import { setUpDashboard } from "./browser.js";
import {
  DEMO_NAMES,
  DEMO_NOW,
  DEMO_REPLAY_ID,
  demoPrompt,
  RUNNING_ID,
  RUNNING_LOG,
} from "./demo.js";

const REPLAY = `/sessions/${DEMO_REPLAY_ID}`;
const LONG_AGO = DEMO_NOW - 24 * 40 * HOUR;
const LONG_STEPS = 2400;

const withText = (row: Row, content: unknown): Row => ({
  ...row,
  message: { ...(row["message"] as Row), content },
});

const result = (key: string, at: number, text: string, failed: boolean): Row =>
  withText(resultRow(`${key}-r`, at, key, failed), [
    {
      type: "tool_result",
      tool_use_id: key,
      is_error: failed,
      content: text,
    },
  ]);

/** Puts every kind of secret into every kind of step. */
const secretRows = (): Row[] =>
  SECRETS.flatMap(({ text }, index) => {
    const at = LONG_AGO + index * 10_000;
    const key = (kind: string): string => `${kind}-${index}`;
    const patch = {
      oldStart: 1,
      newStart: 1,
      lines: text.split("\n").map((line) => `+${line}`),
    };
    return [
      promptRow(key("prompt"), at, text),
      withText(replyRow(key("reply"), at + 1, key("m")), [
        { type: "text", text },
      ]),
      toolRow(key("run"), at + 2, key("run"), "Bash", { command: text }),
      result(key("run"), at + 3, text, false),
      toolRow(key("fail"), at + 4, key("fail"), "Bash", { command: text }),
      result(key("fail"), at + 5, text, true),
      toolRow(key("edit"), at + 6, key("edit"), "Edit", {
        file_path: `/home/robin/acme/storefront/${index}.env`,
        old_string: "",
        new_string: text,
      }),
      {
        ...result(key("edit"), at + 7, "Updated", false),
        toolUseResult: { structuredPatch: [patch] },
      },
      toolRow(key("tool"), at + 8, key("tool"), "Task", { prompt: text }),
    ];
  });

const longRows = (): Row[] =>
  Array.from({ length: LONG_STEPS }, (_step, index) => {
    const at = LONG_AGO + index * 5000;
    const key = `long-${index}`;
    if (index % 100 === 0) return promptRow(key, at, `Prompt ${index}`);
    return toolRow(key, at, key, "Bash", { command: `echo ${index}` });
  });

const dashboard = setUpDashboard(async (logs) => {
  const folder = join(logs, "-home-robin-acme-storefront");
  await mkdir(folder, { recursive: true });
  for (const [id, rows] of [
    ["secrets", secretRows()],
    ["long", longRows()],
  ] as const) {
    const placed = rows.map((row) => ({
      ...row,
      sessionId: id,
      cwd: "/home/robin/acme/storefront",
    }));
    await writeFile(join(folder, `${id}.jsonl`), toLog(placed));
  }
});

const selected = () => dashboard.page.locator(".step[aria-current]");
const inspector = () =>
  dashboard.page.getByRole("region", { name: "Selected step" });
const inspected = async (number: number): Promise<string> => {
  await inspector()
    .getByRole("heading", { name: `Step ${number.toLocaleString("en-US")} of` })
    .waitFor();
  return inspector().innerText();
};

/** Windows puts its own line ends into the clipboard. */
const readClipboard = async (): Promise<string> =>
  (
    await dashboard.page.evaluate(() => navigator.clipboard.readText())
  ).replaceAll("\r\n", "\n");

describe("replay in a real browser", () => {
  test("Replay renders every step kind, an edit with its diff and an error with its fix", async () => {
    const { page, open } = dashboard;
    await open(`${REPLAY}#step-11`, "Refunds over $500");
    const tags = await page.locator(".step .tag").allInnerTexts();
    expect(new Set(tags)).toEqual(
      new Set(["prompt", "reply", "read", "run", "error", "edit", "tool"]),
    );
    expect(await page.locator(".step-title").allInnerTexts()).toContain(
      "5 files and searches",
    );
    const edit = await inspected(11);
    expect(edit).toContain("src/refunds/client.ts");
    expect(await inspector().locator(".diff .removed").count()).toBe(2);
    const added = inspector().locator(".diff .added").first();
    expect(await added.innerText()).toMatch(/^19\s*\+\s*const key = /);

    await page.getByRole("button", { name: "Jump to first error" }).click();
    const error = await inspected(10);
    expect(error).toContain("Timed out after 5000 ms");
    expect(error).toMatch(/step 9\s+pnpm test refunds/);
    expect(error).toMatch(/Worked again in\s+step 14\s+pnpm test refunds/);
    await inspector().getByRole("button", { name: "step 14" }).click();
    expect(await inspected(14)).toContain("14 passed");
  });

  test("the keys j, k, e, f, Space and Esc work", async () => {
    const { page, open } = dashboard;
    const { keyboard } = page;
    await open(REPLAY, "Refunds over $500");
    await inspected(1);
    await keyboard.press("j");
    await inspected(2);
    await keyboard.press("j");
    await inspected(3);
    await keyboard.press("j");
    await inspected(8);
    await keyboard.press("k");
    await inspected(3);
    await keyboard.press("e");
    await inspected(10);
    await keyboard.press("e");
    await inspected(16);
    await keyboard.press("e");
    await inspected(10);

    await keyboard.press("Space");
    await page.getByRole("button", { name: "Pause" }).waitFor();
    await inspected(11);
    await keyboard.press("Space");
    await page.getByRole("button", { name: "Play" }).waitFor();

    await keyboard.press("f");
    const filter = page.getByRole("button", { name: "All", exact: true });
    expect(await filter.evaluate((button) => button.matches(":focus"))).toBe(
      true,
    );
    await keyboard.press("Escape");
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
  });

  test("a #step-N link opens and scrolls to that step", async () => {
    const { page, open } = dashboard;
    await open("/sessions/long#step-1900", "Prompt 0");
    await inspected(1900);
    expect(await selected().innerText()).toContain("echo 1899");
    const list = await page.locator(".step-list").boundingBox();
    const step = await selected().boundingBox();
    if (!list || !step) throw new Error("Nothing is shown");
    expect(step.y).toBeGreaterThanOrEqual(list.y);
    expect(step.y + step.height).toBeLessThanOrEqual(list.y + list.height);
    await page.keyboard.press("j");
    await page.waitForURL(/#step-1901$/);
  });

  test("a session with over 2,000 steps opens fast and draws only the visible ones", async () => {
    const { page, open } = dashboard;
    const started = performance.now();
    await open("/sessions/long", "Prompt 0");
    await selected().waitFor();
    const openMs = performance.now() - started;
    expect(await page.locator(".step").count()).toBeLessThan(60);

    /** From a key press until the changed page is on screen. */
    const stepMs = await page.evaluate(async () => {
      const painted = () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => {
            setTimeout(resolve);
          }),
        );
      const times: number[] = [];
      for (let press = 0; press < 40; press += 1) {
        await painted();
        const begin = performance.now();
        dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
        await painted();
        times.push(performance.now() - begin);
      }
      return times.sort((a, b) => a - b)[20] ?? Infinity;
    });
    console.info(
      `${LONG_STEPS} steps: opened in ${Math.round(openMs)} ms, next step in ${Math.round(stepMs)} ms`,
    );
    expect(openMs).toBeLessThan(budget(4000));
    expect(stepMs).toBeLessThan(budget(150));
    await inspected(41);

    await page.locator(".step-list").evaluate((list) => {
      list.scrollTop = list.scrollHeight;
    });
    await page
      .getByRole("button", { name: `echo ${LONG_STEPS - 1}` })
      .waitFor();
    expect(await page.locator(".step").count()).toBeLessThan(60);
  });

  test("every secret type shows only as a chip, also in the copied summary", async () => {
    const { page, open } = dashboard;
    const lines = SECRETS.flatMap(({ secret }) => secret.split("\n"));
    const expectNoSecret = (text: string): void => {
      for (const line of lines) expect(text.includes(line), line).toBe(false);
    };
    await open("/sessions/secrets", "[hidden: aws-key]");
    const chips = new Map<string, Set<string>>();
    const steps = SECRETS.length * 7;
    for (let number = 1; number <= steps; number += 1) {
      await inspected(number);
      expectNoSecret(await page.content());
      const kind = await inspector().locator(".tag").innerText();
      const seen = chips.get(kind) ?? new Set();
      chips.set(kind, seen);
      for (const chip of await inspector().locator(".secret").allInnerTexts())
        seen.add(chip);
      await page.keyboard.press("j");
    }
    const all = new Set(SECRETS.map(({ type }) => `[hidden: ${type}]`));
    for (const kind of ["prompt", "reply", "run", "error", "edit", "tool"])
      expect(chips.get(kind), kind).toEqual(all);

    await page.getByRole("button", { name: "Copy summary" }).click();
    await page.getByRole("button", { name: "Copied" }).waitFor();
    const copied = await readClipboard();
    expectNoSecret(copied);
    expect(copied).toMatch(/^use \[hidden: aws-key\] now\nProject: storefront/);
  }, 60_000);

  test("hide names removes every real name from Replay and its summary", async () => {
    const { page, open } = dashboard;
    await page.keyboard.press("h");
    await open(REPLAY, /^Session \d+$/);
    for (let number = 1; ; number += 1) {
      const html = (await page.content()).toLowerCase();
      for (const name of [...DEMO_NAMES, "payments api"])
        expect(html, `step ${number}`).not.toContain(name);
      if ((await selected().innerText()).includes("7:44")) break;
      await page.keyboard.press("j");
    }
    await page.getByRole("button", { name: "Copy summary" }).click();
    await page.getByRole("button", { name: "Copied" }).waitFor();
    const copied = await readClipboard();
    for (const name of DEMO_NAMES)
      expect(copied.toLowerCase()).not.toContain(name);
    expect(copied).toContain("- …/Project D/src/refunds/client.ts (+11 -3)");
  });

  test("on a phone a tapped step opens the inspector below it", async () => {
    const { page, open } = dashboard;
    await page.setViewportSize({ width: 400, height: 900 });
    await open(REPLAY, "Refunds over $500");
    await page.getByRole("button", { name: "edit CHANGELOG.md" }).click();
    expect(await inspected(23)).toContain("no longer time out");
    const step = await selected().boundingBox();
    const details = await inspector().boundingBox();
    if (!step || !details) throw new Error("Nothing is shown");
    expect(details.y).toBeCloseTo(step.y + step.height, 0);
    expect(await inspector().count()).toBe(1);
  });

  test("a running session gets its new steps", async () => {
    const { page, logs, open } = dashboard;
    await open(`/sessions/${RUNNING_ID}`, "Add a retry");
    await page.getByRole("button", { name: "Prompts" }).click();
    await appendFile(
      join(logs, ...RUNNING_LOG.split("/")),
      demoPrompt("Now rename it"),
    );
    await page.getByRole("button", { name: "Now rename it" }).waitFor();
  });
}, 30_000);
