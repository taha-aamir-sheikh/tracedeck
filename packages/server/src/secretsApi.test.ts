import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MINUTE,
  MONDAY,
  promptRow,
  SECRETS,
  toLog,
  toolRow,
} from "@tracedeck/core/fixtures";
import { expect, test } from "vitest";
import type { SecretReport, SessionReplay } from "./api.js";
import { startHarness } from "./testing/harness.js";

const ROWS = SECRETS.flatMap(({ text }, index) => [
  promptRow(`p${index}`, MONDAY + index * MINUTE, `Step ${index}`),
  toolRow(`t${index}`, MONDAY + index * MINUTE + 1, `t${index}`, "Bash", {
    command: text,
  }),
]);

test("every secret type is found, and no answer or saved file holds more than a masked preview", async () => {
  const { get, home, log } = await startHarness(toLog(ROWS));
  const reply = await get("/api/secrets");
  const findings = JSON.parse(reply.body) as SecretReport[];
  expect(new Set(findings.map(({ type }) => type))).toEqual(
    new Set(SECRETS.map(({ type }) => type)),
  );
  for (const { preview, places } of findings) {
    expect(preview).toMatch(/^(?:\S{4}•{8}\S{2}|•{8})$/u);
    expect(places[0]?.path).toBe(log);
  }
  const texts = [
    reply.body,
    await readFile(join(home, ".tracedeck", "config.json"), "utf8"),
  ];
  for (const path of [
    "/api/summary",
    "/api/sessions",
    "/api/sessions/session-1",
    "/api/sessions/session-1?part=start",
  ])
    texts.push((await get(path)).body);
  for (const { secret } of SECRETS)
    for (const line of secret.split("\n"))
      for (const text of texts) expect(text).not.toContain(line);
});

test("every finding links to the replay step that shows it", async () => {
  const { get } = await startHarness(toLog(ROWS));
  const findings = JSON.parse(
    (await get("/api/secrets")).body,
  ) as SecretReport[];
  const { steps } = JSON.parse(
    (await get("/api/sessions/session-1")).body,
  ) as SessionReplay;
  for (const { type, places } of findings)
    for (const { step } of places)
      expect(steps[step - 1]?.text).toContain(`[hidden:${type}]`);
});

test("the first part of a long session comes with the number of all steps", async () => {
  const rows = Array.from({ length: 900 }, (_row, index) =>
    toolRow(`r${index}`, MONDAY + index * MINUTE, `t${index}`, "Bash", {
      command: `echo ${index}`,
    }),
  );
  const { get } = await startHarness(toLog(rows));
  const read = async (path: string): Promise<SessionReplay> =>
    JSON.parse((await get(path)).body) as SessionReplay;
  const start = await read("/api/sessions/session-1?part=start");
  const all = await read("/api/sessions/session-1");
  expect(start.steps).toHaveLength(200);
  expect(start.totalSteps).toBe(900);
  expect(all.totalSteps).toBe(900);
  expect(start.steps).toEqual(all.steps.slice(0, 200));
});
