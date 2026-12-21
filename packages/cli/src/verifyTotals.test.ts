import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";

const SCRIPT = join(import.meta.dirname, "../../../scripts/verify-totals.mjs");

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-totals-"));
});
afterEach(() => rm(home, { recursive: true, force: true }));

const reply = (uuid: string, messageId: string, more = {}) =>
  JSON.stringify({
    uuid,
    type: "assistant",
    sessionId: "session-a",
    timestamp: "2026-01-05T10:00:00.000Z",
    cwd: "/work/shop",
    message: {
      id: messageId,
      model: "claude-opus-5-5",
      content: [],
      usage: {
        input_tokens: 10,
        output_tokens: 20,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 4000,
      },
    },
    ...more,
  });

test("raw log totals match TraceDeck's, with repeats, broken lines and sub-agents", async () => {
  const claude = join(home, ".claude");
  const project = join(claude, "projects", "-work-shop");
  await mkdir(join(project, "session-a", "subagents"), { recursive: true });
  await writeFile(
    join(project, "session-a.jsonl"),
    [
      reply("r1", "m1"),
      reply("r2", "m1"), // the same reply, written again
      "{broken",
      reply("r3", "m2"),
      reply("r4", "m3", { isApiErrorMessage: true }),
      "",
    ].join("\n"),
  );
  await writeFile(
    join(project, "session-a", "subagents", "agent-1.jsonl"),
    `${reply("r5", "m4", { isSidechain: true })}\n`,
  );
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [SCRIPT, "--claude", claude, "session-a"],
    { env: { ...process.env, HOME: home, USERPROFILE: home } },
  ).catch((error: unknown) => {
    // Shows why it failed, which execFile keeps out of its message.
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${stdout ?? ""}${stderr ?? ""}`);
  });
  expect(stdout).toContain("| session- | output_tokens | 60 | 60 | 0.00% |");
  expect(stdout).toContain("| session- | cache_read_tokens | 12000 | 12000 |");
  expect(stdout).not.toMatch(/[1-9]\.\d\d%|0\.[1-9]\d%/);
});

test("fails when the totals differ", async () => {
  const claude = join(home, ".claude");
  const project = join(claude, "projects", "-work-shop");
  await mkdir(project, { recursive: true });
  // TraceDeck waits for the end of a line that Claude Code may still be writing.
  await writeFile(join(project, "session-a.jsonl"), reply("r1", "m1"));
  await expect(
    promisify(execFile)(process.execPath, [SCRIPT, "--claude", claude], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
    }),
  ).rejects.toMatchObject({ code: 1 });
});
