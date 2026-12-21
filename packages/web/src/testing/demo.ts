import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  HOUR,
  limitRow,
  MINUTE,
  OVERNIGHT,
  promptRow,
  randomText,
  replyRow,
  resultRow,
  toLog,
  toolRow,
  type Row,
} from "@tracedeck/core/fixtures";

import { replayLog } from "./demoReplay.js";

const DAY = 24 * HOUR;
const WEDNESDAY = Date.UTC(2026, 0, 14, 14, 8);

/**
 * The last Wednesday at 14:08. Made-up logs end here, so they are recent and never in the
 * future, and every run has the same weekday and time.
 */
export const DEMO_NOW =
  WEDNESDAY + Math.floor((Date.now() - WEDNESDAY) / (7 * DAY)) * 7 * DAY;
const ROOT = "/home/robin/acme";

export const DEMO_PROJECTS = [
  "storefront",
  "payments-api",
  "docs-site",
  "mobile-app",
  "infra-tools",
];
/** Nothing of this may stay on a page while names are hidden. */
export const DEMO_NAMES = [...DEMO_PROJECTS, "robin", "acme"];
export const DEMO_SECRET = `ghp_${randomText(36)}`;
const DEMO_ENV_FILE = [
  `AWS_ACCESS_KEY_ID=AKIA${randomText(16).toUpperCase()}`,
  `SESSION_SECRET=${randomText(40).slice(8)}`,
  "DATABASE_URL=postgres://shop:hunter2@db.internal:5432/shop",
].join("\n");

const PROMPTS = [
  "Add a retry to the webhook handler and test it",
  "Why does the cart total round differently on mobile?",
  "Move the price formatter from storefront into a shared package",
  `Update src/checkout.ts to use the new tax table in ${ROOT}/storefront/data`,
  "Write a migration that adds an index to orders",
  `Clone it with ${DEMO_SECRET} and run the tests`,
  "Explain how refunds flow through payments api",
  "Make the image gallery work with a keyboard",
  "Find out why the nightly build takes 40 minutes",
  "Document the rate limits for the public endpoints",
];

const FOLLOW_UP = "Run the whole test suite again and fix what breaks";

interface SessionPlan {
  readonly id: string;
  readonly project: string;
  readonly start: number;
  /** Replies, one every `every` milliseconds. */
  readonly replies: number;
  readonly every?: number;
  readonly prompt: string;
  readonly contextPeak?: number;
  readonly failures?: number;
  readonly limitResetsAt?: number;
  readonly limitType?: "five_hour" | "seven_day";
  /** Starts by reading a file with secrets. */
  readonly readsEnvFile?: boolean;
}

/** The same "random" numbers on every run. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function logOf(plan: SessionPlan): Uint8Array {
  const { id, project, start, replies, every = 90_000, prompt } = plan;
  const { contextPeak = 260_000, failures = 0, limitResetsAt } = plan;
  const { limitType = "five_hour", readsEnvFile = false } = plan;
  const random = randomNumbers(id.length * 7919 + replies * 104_729 + 1);
  const place = { cwd: `${ROOT}/${project}`, sessionId: id };
  const rows: Row[] = [];
  const add = (row: Row): void => void rows.push({ ...row, ...place });
  for (let index = 0; index < replies; index += 1) {
    const at = start + index * every;
    const key = `${id}-${index}`;
    if (index % 12 === 0)
      add(promptRow(`${key}-p`, at, index % 24 === 0 ? prompt : FOLLOW_UP));
    const fails = index > 0 && index <= failures;
    const tool = toolRow(`${key}-t`, at + 5000, key, "Bash", {
      command: "pnpm test",
    });
    const context = Math.round((contextPeak * (index + 1)) / replies);
    const usage = {
      input_tokens: 4,
      output_tokens: 2500 + Math.round(random() * 9000),
      cache_creation_input_tokens: 3000,
      cache_read_input_tokens: context,
    };
    const message = { ...(tool["message"] as Row), id: key, usage };
    add({ ...tool, message });
    add(resultRow(`${key}-r`, at + 9000, key, fails));
  }
  if (readsEnvFile) {
    const key = `${id}-env`;
    add(toolRow(key, start + 1000, key, "Read", { file_path: ".env" }));
    const row = resultRow(`${key}-r`, start + 2000, key, false);
    const content = [
      { type: "tool_result", tool_use_id: key, content: DEMO_ENV_FILE },
    ];
    add({ ...row, message: { role: "user", content } });
  }
  const end = start + replies * every;
  const last = replyRow(`${id}-end`, end, `${id}-end`);
  const usage = { output_tokens: 900, cache_read_input_tokens: contextPeak };
  add({ ...last, message: { ...(last["message"] as Row), usage } });
  if (limitResetsAt !== undefined)
    add(limitRow(`${id}-limit`, end, limitType, limitResetsAt));
  return toLog(rows);
}

const sessionId = (index: number): string =>
  `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

/** The session with every kind of step. */
export const DEMO_REPLAY_ID = sessionId(3);

function pastSessions(): SessionPlan[] {
  const random = randomNumbers(42);
  return Array.from({ length: 52 }, (_session, index) => {
    // All within the last 30 days.
    const day = Math.floor(index * 0.55) + 1;
    const start = DEMO_NOW - day * DAY - Math.round(random() * 5 * HOUR);
    const reachesLimit = index % 11 === 3;
    const replies = reachesLimit ? 225 : 14 + Math.round(random() * 60);
    const project =
      DEMO_PROJECTS[Math.floor(random() ** 1.6 * DEMO_PROJECTS.length)];
    return {
      id: sessionId(index + 10),
      project: project ?? "storefront",
      start,
      replies,
      prompt: PROMPTS[index % PROMPTS.length] ?? "",
      ...(reachesLimit
        ? { every: MINUTE, limitResetsAt: start + 5 * HOUR }
        : {}),
      ...(index === 2 ? { contextPeak: 910_000 } : {}),
      ...(index % 9 === 5 ? { failures: 3 + (index % 4) } : {}),
      ...(index === 6 ? { replies: 80, every: 4 * MINUTE } : {}),
      ...(index % 20 === 4 ? { readsEnvFile: true } : {}),
      ...(index === 24
        ? { limitResetsAt: start + 2 * DAY, limitType: "seven_day" as const }
        : {}),
    };
  });
}

const RUNNING: readonly SessionPlan[] = [
  {
    id: sessionId(1),
    project: "storefront",
    start: DEMO_NOW - 96 * MINUTE,
    replies: 95,
    every: MINUTE,
    prompt: "Add a retry to the webhook handler and test it",
    contextPeak: 420_000,
  },
  {
    id: sessionId(2),
    project: "payments-api",
    start: DEMO_NOW - 31 * MINUTE,
    replies: 20,
    prompt: "Find out why refunds are slow in payments-api",
    contextPeak: 810_000,
  },
];

export const RUNNING_ID = sessionId(1);
export const RUNNING_LOG = `-home-robin-acme-storefront/${RUNNING_ID}.jsonl`;

/** Adds one prompt to a running demo session, as Claude Code would. */
export const demoPrompt = (text: string): Uint8Array =>
  toLog([
    {
      ...promptRow(`live-${text}`, DEMO_NOW, text),
      cwd: `${ROOT}/storefront`,
      sessionId: sessionId(1),
    },
  ]);

/**
 * The overnight session's evening is before the last 30 days, and its morning, with two
 * subagents at once, is within them.
 */
const BOUNDARY_MORNING = DEMO_NOW - 30 * DAY + HOUR;

/** A session without a prompt or cost, such as one opened and closed at once. */
const EMPTY_ID = sessionId(4);
const emptyLog = (): Uint8Array => {
  const row = replyRow(`${EMPTY_ID}-r`, DEMO_NOW - 2 * DAY, `${EMPTY_ID}-r`);
  const usage = { input_tokens: 0, output_tokens: 0 };
  return toLog([
    {
      ...row,
      message: { ...(row["message"] as Row), usage },
      cwd: `${ROOT}/storefront`,
      sessionId: EMPTY_ID,
    },
  ]);
};

/** Made-up keys, so the Secret Shield's groups can be tested without a real secret. */
export const DEMO_TEMPORARY_KEY = `ASIA${randomText(16).toUpperCase()}`;
export const DEMO_DOCS_KEY = "AKIAIOSFODNN7EXAMPLE";
export const DEMO_TEST_FILE_KEY = `sk-ant-api03-${randomText(93)}`;
/** Stripe's test mode, which shows every group of the Secret Shield in the demo. */
export const DEMO_TEST_VALUE = `sk_test_${randomText(24)}`;
const KEYS_ID = sessionId(5);

/** A session with a temporary AWS key, a key from AWS's docs and a real-looking one in a test file. */
function keysLog(): Uint8Array {
  const start = DEMO_NOW - 3 * DAY;
  const place = { cwd: `${ROOT}/infra-tools`, sessionId: KEYS_ID };
  const read = toolRow(`${KEYS_ID}-t`, start + 2000, `${KEYS_ID}-t`, "Read", {
    file_path: `${ROOT}/infra-tools/tests/fixtures/keys.ts`,
  });
  const result = resultRow(`${KEYS_ID}-r`, start + 3000, `${KEYS_ID}-t`, false);
  const content = [
    {
      type: "tool_result",
      tool_use_id: `${KEYS_ID}-t`,
      content: `export const KEY = "${DEMO_TEST_FILE_KEY}";\nexport const STRIPE = "${DEMO_TEST_VALUE}";`,
    },
  ];
  return toLog(
    [
      promptRow(
        `${KEYS_ID}-p`,
        start,
        `Set up the AWS client with ${DEMO_TEMPORARY_KEY}, like ${DEMO_DOCS_KEY} in the docs`,
      ),
      read,
      { ...result, message: { role: "user", content } },
    ].map((row) => ({ ...row, ...place })),
  );
}

/** Writes the demo logs into a home folder and returns the logs folder. */
export async function writeDemo(home: string): Promise<string> {
  const logs = join(home, ".claude", "projects");
  const write = async (path: string, data: string | Uint8Array) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  };
  await write(join(home, ".tracedeck", "config.json"), '{"plan":"max"}');
  for (const plan of [...pastSessions(), ...RUNNING]) {
    const folder = `-home-robin-acme-${plan.project}`;
    await write(join(logs, folder, `${plan.id}.jsonl`), logOf(plan));
  }
  await write(
    join(logs, "-home-robin-acme-payments-api", `${DEMO_REPLAY_ID}.jsonl`),
    replayLog(
      DEMO_REPLAY_ID,
      `${ROOT}/payments-api`,
      DEMO_NOW - DAY - 4 * HOUR,
    ),
  );
  for (const [name, log] of Object.entries(
    OVERNIGHT.logs(BOUNDARY_MORNING, `${ROOT}/docs-site`),
  ))
    await write(join(logs, "-home-robin-acme-docs-site", name), log);
  await write(
    join(logs, "-home-robin-acme-storefront", `${EMPTY_ID}.jsonl`),
    emptyLog(),
  );
  await write(
    join(logs, "-home-robin-acme-infra-tools", `${KEYS_ID}.jsonl`),
    keysLog(),
  );
  return logs;
}
