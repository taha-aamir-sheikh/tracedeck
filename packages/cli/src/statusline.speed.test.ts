import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERF_RUN } from "@tracedeck/core/fixtures";
import { expect, onTestFinished, test } from "vitest";

const MAIN = join(import.meta.dirname, "..", "dist", "main.js");
const ROUNDS = 15;

test("the status line takes less than 100 ms, also with a large cache", async () => {
  const home = await mkdtemp(join(tmpdir(), "tracedeck-speed-"));
  onTestFinished(() => rm(home, { recursive: true, force: true }));
  const folder = join(home, ".tracedeck");
  await mkdir(folder);
  await writeFile(join(folder, "cache.json"), "x".repeat(50_000_000));
  const now = Date.now();
  await writeFile(
    join(folder, "status.json"),
    JSON.stringify({ savedAt: now, windowEnd: now + 6e6, windowShare: 0.57 }),
  );

  const input = JSON.stringify({ context_window: { used_percentage: 42 } });
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  const time = (...args: string[]): { ms: number; out: string } => {
    const began = performance.now();
    const { stdout } = spawnSync(process.execPath, args, { env, input });
    return { ms: performance.now() - began, out: stdout.toString() };
  };
  const median = (times: number[]): number =>
    Math.round(times.sort((a, b) => a - b)[ROUNDS >> 1] ?? Infinity);

  const line: number[] = [];
  const bare: number[] = [];
  for (let round = 0; round < ROUNDS; round += 1) {
    const { ms, out } = time(MAIN, "statusline");
    expect(out).toMatch(/^TraceDeck · window ≈57% · resets .* · ctx 42%\n$/);
    line.push(ms);
    bare.push(time("-e", "0").ms);
  }
  const [total, node] = [median(line), median(bare)];
  console.info(`Status line: ${total} ms. Node alone: ${node} ms.`);
  expect(total - node).toBeLessThan(node);
  // Busy and shared machines can need nearly that long to start Node alone.
  if (PERF_RUN) expect(total).toBeLessThan(100);
}, 30_000);
