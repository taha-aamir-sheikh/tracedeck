import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  HOUR,
  MONDAY,
  promptRow,
  randomText,
  toLog,
} from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import type { ConfigReply, SecretReport } from "./api.js";
import { parseDismissFile, parseDismissRequest } from "./dismissals.js";
import { startHarness } from "./testing/harness.js";

const KEY = `ghp_${randomText(36)}`;

const sha256 = async (path: string): Promise<string> =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

async function start() {
  const harness = await startHarness(
    toLog([promptRow("p", MONDAY, `Clone it with ${KEY} please`)]),
  );
  const { get, send, cookie, server, home } = harness;
  const { csrf } = JSON.parse((await get("/api/config")).body) as ConfigReply;
  const headers = { cookie, origin: server.origin, "x-tracedeck-csrf": csrf };
  return {
    ...harness,
    file: join(home, ".tracedeck", "dismissed.json"),
    secrets: async () =>
      JSON.parse((await get("/api/secrets")).body) as SecretReport[],
    dismiss: (body: unknown, more: Record<string, string> = {}) =>
      send(
        "/api/dismissals",
        { ...headers, ...more },
        "PUT",
        JSON.stringify(body),
      ),
  };
}

describe("dismissing a secret", () => {
  test("keeps only a salted hash, reason and date, and never touches the logs", async () => {
    const { secrets, dismiss, file, log } = await start();
    const before = await sha256(log);
    const [found] = await secrets();
    if (!found) throw new Error("No secret found");
    expect(found).toMatchObject({ dismissed: null });
    expect(found.id).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(found)).not.toContain("print");

    expect(await dismiss({ id: found.id, reason: "rotated" })).toMatchObject({
      status: 204,
    });
    expect((await secrets())[0]?.dismissed).toMatchObject({
      reason: "rotated",
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown,
    });
    const saved = await readFile(file, "utf8");
    for (const part of [KEY, KEY.slice(0, 4), KEY.slice(4, 12), KEY.slice(-2)])
      expect(saved).not.toContain(part);
    expect(saved).not.toContain(found.preview);
    expect(parseDismissFile(JSON.parse(saved))).not.toBeNull();
    expect(await sha256(log)).toBe(before);

    expect(await dismiss({ id: found.id, reason: null })).toMatchObject({
      status: 204,
    });
    expect((await secrets())[0]?.dismissed).toBeNull();
    expect(await sha256(log)).toBe(before);
  });

  test("a short secret seen after its dismissal shows again, as it cannot be told from a new one", async () => {
    let now = MONDAY + HOUR;
    const link = (password: string) => `postgres://admin:${password}@db/shop`;
    const { get, send, cookie, server } = await startHarness(
      toLog([
        promptRow("a", MONDAY, link("hunter2")),
        promptRow("b", MONDAY + 2 * HOUR, link("Zq81-vNp")),
      ]),
      () => now,
    );
    const { csrf } = JSON.parse((await get("/api/config")).body) as ConfigReply;
    const headers = { cookie, origin: server.origin, "x-tracedeck-csrf": csrf };
    const secrets = async () =>
      JSON.parse((await get("/api/secrets")).body) as SecretReport[];
    const [found] = await secrets();
    if (!found) throw new Error("No secret found");
    const dismiss = () =>
      send(
        "/api/dismissals",
        headers,
        "PUT",
        JSON.stringify({ id: found.id, reason: "test-value" }),
      );
    await dismiss();
    expect((await secrets())[0]?.dismissed).toBeNull();
    now = MONDAY + 3 * HOUR;
    await dismiss();
    expect((await secrets())[0]?.dismissed).toMatchObject({
      reason: "test-value",
    });
  });

  test("refuses a missing token and anything but an id and a known reason", async () => {
    const { secrets, dismiss } = await start();
    const id = (await secrets())[0]?.id ?? "";
    expect(
      (await dismiss({ id, reason: "rotated" }, { "x-tracedeck-csrf": "x" }))
        .status,
    ).toBe(403);
    for (const body of [
      { id, reason: "because" },
      { id: "../../etc", reason: "rotated" },
      { id, reason: "rotated", value: KEY },
      { id },
      [id],
    ])
      expect((await dismiss(body)).status).toBe(400);
    expect((await secrets())[0]?.dismissed).toBeNull();
  });

  test.each([
    [{ id: "a".repeat(64), reason: "test-value" }, true],
    [{ id: "a".repeat(64), reason: "not-a-secret" }, true],
    [{ id: "a".repeat(64), reason: null }, true],
    [{ id: "A".repeat(64), reason: "rotated" }, false],
    [{ id: "a".repeat(63), reason: "rotated" }, false],
    [null, false],
  ])("parses %j: %s", (body, valid) => {
    expect(parseDismissRequest(body) !== null).toBe(valid);
  });
});
