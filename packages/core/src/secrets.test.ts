import { describe, expect, test } from "vitest";
import {
  HOUR,
  MINUTE,
  MONDAY,
  promptRow,
  randomText,
  replyRow,
  resultRow,
  SECRETS,
  summaryOf,
  toLog,
  toolRow,
  type Row,
} from "./fixtures.js";
import { replaySteps } from "./replay.js";
import { reportQuery } from "./reportQuery.js";
import { maskedSecrets } from "./secrets.js";
import { secretsData } from "./secretsData.js";
import { buildSessions } from "./sessions.js";
import { stepNumbers, stepsStart } from "./stepIndex.js";
import type { FileSummary } from "./summary.js";

const KEY = `AKIA${randomText(14).toUpperCase()}Q7`;

const dataOf = (files: readonly FileSummary[]) =>
  secretsData(
    reportQuery(
      buildSessions(files, () => null),
      {
        days: 7,
        matchesProject: () => true,
        plan: "max",
        now: MONDAY + 400 * 24 * HOUR,
        timeZone: "UTC",
      },
    ),
  );

const output = (id: string, at: number, toolId: string, text: string): Row => ({
  ...resultRow(id, at, toolId, false),
  message: {
    role: "user",
    content: [{ type: "tool_result", tool_use_id: toolId, content: text }],
  },
});

describe("masked previews", () => {
  test("show the first 4 and last 2 characters only", () => {
    expect(maskedSecrets(`use ${KEY} now`)).toMatchObject([
      { type: "aws-key", preview: "AKIA••••••••Q7", count: 1 },
    ]);
  });

  test("show nothing of a short secret, because its ends give too much away", () => {
    expect(maskedSecrets("postgres://admin:hunter2@db/shop")).toEqual([
      {
        type: "url-password",
        preview: "••••••••",
        print: "",
        test: null,
        count: 1,
      },
    ]);
  });

  test("a private key shows its content, however its lines are escaped", () => {
    const key = `-----BEGIN PRIVATE KEY-----\n${randomText(64)}\n-----END PRIVATE KEY-----`;
    const [plain] = maskedSecrets(key);
    expect(plain?.preview).toBe(
      `${randomText(4)}••••••••${randomText(64).slice(-2)}`,
    );
    expect(maskedSecrets(JSON.stringify(key))).toEqual([plain]);
  });

  test.each(SECRETS)("$name is found as $type", ({ text, type, secret }) => {
    const found = maskedSecrets(`${text}\n${text}`);
    expect(found.map((item) => [item.type, item.count])).toEqual([[type, 2]]);
    expect(JSON.stringify(found)).not.toContain(secret);
  });
});

describe("secretsData", () => {
  test("finds secrets in prompts, replies, calls, long outputs, details and attached files", async () => {
    const file = `x\n`.repeat(3000) + KEY;
    const rows = [
      promptRow("p", MONDAY, "Look around"),
      toolRow("a", MONDAY + 1, "t1", "Read", { file_path: "/work/shop/.env" }),
      output("b", MONDAY + 2, "t1", file),
      toolRow("c", MONDAY + 3, "t2", "Edit", { file_path: "/work/shop/a" }),
      {
        ...output("d", MONDAY + 4, "t2", "Updated"),
        toolUseResult: { originalFile: `${KEY}\n` },
      },
      {
        ...promptRow("e", MONDAY + 5, ""),
        type: "attachment",
        attachment: { type: "file", content: { text: KEY } },
      },
      toolRow("f", MONDAY + 6, "t3", "Bash", { command: `echo ${KEY}` }),
      promptRow("g", MONDAY + 7, KEY),
    ];
    const summary = await summaryOf(rows);
    expect(dataOf([summary])).toEqual([
      {
        type: "aws-key",
        preview: "AKIA••••••••Q7",
        print: expect.stringMatching(/^[0-9a-f]{12}$/) as unknown,
        test: null,
        count: 5,
        sessions: 1,
        firstSeen: new Date(MONDAY + 2).toISOString(),
        lastSeen: new Date(MONDAY + 7).toISOString(),
        places: [
          {
            sessionId: "session-1",
            project: "shop",
            file: "-work-shop/session-1.jsonl",
            step: 2,
            count: 5,
          },
        ],
      },
    ]);
    expect(JSON.stringify(summary)).not.toContain(KEY);
  });

  test("a value found by its name only in test files looks like a test value, until it is seen elsewhere", async () => {
    const PASSWORD = `DB_PASSWORD=${randomText(24)}`;
    const inTests = [
      toolRow("a", MONDAY + 1, "t1", "Read", {
        file_path: "/work/shop/tests/fixtures/keys.ts",
      }),
      output("b", MONDAY + 2, "t1", `${PASSWORD}\nconst key = "${KEY}";`),
      toolRow("c", MONDAY + 3, "t2", "Write", {
        file_path: "/work/shop/src/auth.spec.ts",
        content: `${PASSWORD}\n${KEY}`,
      }),
    ];
    const tested = dataOf([await summaryOf(inTests)]);
    expect(tested.map(({ type, test }) => [type, test])).toEqual(
      expect.arrayContaining([
        ["secret", "test-path"],
        ["aws-key", null],
      ]),
    );
    const both = [...inTests, promptRow("d", MONDAY + 4, PASSWORD)];
    expect(dataOf([await summaryOf(both)]).map(({ test }) => test)).toEqual([
      null,
      null,
    ]);
  });

  test("documentation keys are named as such", async () => {
    const rows = [
      promptRow("a", MONDAY, "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE"),
    ];
    expect(dataOf([await summaryOf(rows)])).toMatchObject([
      { type: "aws-key", test: "documentation" },
    ]);
  });

  test("counts a secret once when an output and its details repeat it", async () => {
    const row = output("b", MONDAY + 2, "t1", KEY);
    const summary = await summaryOf([
      toolRow("a", MONDAY, "t1", "Bash", { command: "env" }),
      { ...row, toolUseResult: { stdout: `${KEY}\n` } },
    ]);
    expect(dataOf([summary])[0]?.count).toBe(1);
  });

  test("a row copied into another session counts once but names both files", async () => {
    const row = promptRow("p", MONDAY, KEY);
    const [finding] = dataOf([
      await summaryOf([row], "s1"),
      await summaryOf([row, replyRow("r", MONDAY + HOUR, "m")], "s2"),
    ]);
    expect(finding).toMatchObject({ count: 1, sessions: 2 });
    expect(finding?.places.map(({ file }) => file)).toEqual([
      "-work-shop/s1.jsonl",
      "-work-shop/s2.jsonl",
    ]);
  });

  test("lists cloud and payment keys first, then source control, then the rest", async () => {
    const rows = [...SECRETS]
      .reverse()
      .map(({ text }, index) => promptRow(`p${index}`, MONDAY + index, text));
    const types = dataOf([await summaryOf(rows)]).map(({ type }) => type);
    expect([...new Set(types)]).toEqual([
      "aws-key",
      "google-key",
      "stripe-key",
      "anthropic-key",
      "openai-key",
      "github-token",
      "npm-token",
      "slack-token",
      "private-key",
      "connection-password",
      "url-password",
      "auth-header",
      "jwt",
      "secret",
    ]);
  });
});

describe("step numbers without reading the logs", () => {
  /** A main log and a subagent log that also holds a copied row. */
  const logs = (): [Row[], Row[]] => {
    const main: Row[] = [];
    for (let index = 0; index < 40; index += 1) {
      const at = MONDAY + index * MINUTE;
      const tool = `tool-${index}`;
      if (index % 7 === 0) main.push(promptRow(`p-${index}`, at, "Go on"));
      main.push(toolRow(`t-${index}`, at + 1, tool, "Bash"));
      main.push(resultRow(`r-${index}`, at + 2, tool, index % 5 === 0));
    }
    const side = Array.from({ length: 30 }, (_row, index) =>
      toolRow(`s-${index}`, MONDAY + index * 50_000, `side-${index}`, "Read"),
    );
    return [main, [...main.slice(0, 5), ...side]];
  };

  test("match the numbers of the replay", async () => {
    const rows = logs();
    const files = await Promise.all(rows.map((log) => summaryOf(log)));
    const steps = await replaySteps(rows.map((log) => [toLog(log)]));
    const numberOf = stepNumbers(files);
    const numbers = files
      .flatMap((file) =>
        file.steps.flatMap(([at, row, count]) =>
          Array.from({ length: count }, (_step, place) => ({
            at,
            number: numberOf([row, place]),
          })),
        ),
      )
      .sort((a, b) => a.number - b.number);
    expect(new Set(numbers.map(({ number }) => number)).size).toBe(
      steps.length,
    );
    for (const { at, number } of numbers)
      expect(steps[number - 1]?.at).toBe(new Date(at).toISOString());
  });

  test("the start of a replay equals the start of the whole replay", async () => {
    const rows = logs();
    const files = await Promise.all(rows.map((log) => summaryOf(log)));
    const all = await replaySteps(rows.map((log) => [toLog(log)]));
    const { until, total } = stepsStart(files, 20);
    expect(total).toBe(all.length);
    const start = await replaySteps(
      rows.map((log) => [toLog(log)]),
      until ?? Infinity,
    );
    expect(start.length).toBeGreaterThanOrEqual(20);
    expect(start.length).toBeLessThan(30);
    expect(start.map(({ at, title }) => [at, title])).toEqual(
      all.slice(0, start.length).map(({ at, title }) => [at, title]),
    );
    expect(stepsStart(files, 1000).until).toBeNull();
  });
});
