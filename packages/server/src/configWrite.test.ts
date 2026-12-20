import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { MONDAY, promptRow, toLog } from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import type { ConfigReply } from "./api.js";
import { DEFAULT_CONFIG, parseConfig } from "./config.js";
import { startHarness, type Harness } from "./testing/harness.js";

const WANTED = {
  plan: "ultra",
  alerts: { ...DEFAULT_CONFIG.alerts, limitPercent: 65, notify: true },
};

const csrfOf = async ({ get }: Harness): Promise<string> =>
  (JSON.parse((await get("/api/config")).body) as ConfigReply).csrf;

const startServer = async () => {
  const harness = await startHarness(toLog([promptRow("p", MONDAY, "hi")]));
  const { send, cookie, server, home } = harness;
  const csrf = await csrfOf(harness);
  const good = { cookie, origin: server.origin, "x-tracedeck-csrf": csrf };
  const file = join(home, ".tracedeck", "config.json");
  return {
    ...harness,
    csrf,
    good,
    file,
    put: (
      headers: Record<string, string>,
      body: unknown,
      path = "/api/config",
    ) =>
      send(
        path,
        headers,
        "PUT",
        typeof body === "string" ? body : JSON.stringify(body),
      ),
    saved: () => readFile(file, "utf8"),
  };
};

describe("changing the config", () => {
  test("saves a valid config and uses it at once", async () => {
    const { put, good, saved, get, file } = await startServer();
    expect(await put(good, WANTED)).toMatchObject({ status: 204, body: "" });
    expect(JSON.parse(await saved())).toEqual(WANTED);
    expect(JSON.parse((await get("/api/config")).body)).toMatchObject(WANTED);
    expect(JSON.parse((await get("/api/summary")).body)).toMatchObject({
      plan: "ultra",
      planPriceUsd: 200,
    });
    if (process.platform !== "win32")
      expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  test("a missing or wrong CSRF token gets 403", async () => {
    const { put, good, cookie, server, saved, csrf } = await startServer();
    const before = await saved();
    const { origin } = server;
    expect((await put({ cookie, origin }, WANTED)).status).toBe(403);
    for (const wrong of ["", "0".repeat(64), csrf.slice(1), `${csrf}0`]) {
      const headers = { ...good, "x-tracedeck-csrf": wrong };
      expect((await put(headers, WANTED)).status).toBe(403);
    }
    expect(await saved()).toBe(before);
  });

  test("every run has its own CSRF token", async () => {
    const [one, two] = [await startServer(), await startServer()];
    expect(one.csrf).toMatch(/^[0-9a-f]{64}$/);
    expect(two.csrf).not.toBe(one.csrf);
  });

  test("another or no origin gets 403, and no cookie gets 401", async () => {
    const { put, good, saved, server, csrf, cookie } = await startServer();
    const before = await saved();
    for (const origin of ["https://evil.com", "null", "http://127.0.0.1:1"])
      expect((await put({ ...good, origin }, WANTED)).status).toBe(403);
    const noOrigin = { cookie, "x-tracedeck-csrf": csrf };
    expect((await put(noOrigin, WANTED)).status).toBe(403);
    const noCookie = { origin: server.origin, "x-tracedeck-csrf": csrf };
    expect((await put(noCookie, WANTED)).status).toBe(401);
    expect(await saved()).toBe(before);
  });

  test("an invalid body gets 400", async () => {
    const { put, good, saved } = await startServer();
    const before = await saved();
    const alerts = (more: object) => ({
      plan: "max",
      alerts: { ...WANTED.alerts, ...more },
    });
    for (const body of [
      "",
      "{",
      "null",
      "[]",
      "1",
      {},
      { plan: "max" },
      { alerts: WANTED.alerts },
      { ...WANTED, plan: "free" },
      { ...WANTED, plan: ["max"] },
      { ...WANTED, alerts: null },
      { ...WANTED, alerts: {} },
      alerts({ limitOn: "yes" }),
      alerts({ limitPercent: 9 }),
      alerts({ limitPercent: 101 }),
      alerts({ limitPercent: "80" }),
      alerts({ paceMultiple: 0.5 }),
      alerts({ paceMultiple: 21 }),
      alerts({ notify: 1 }),
      "x".repeat(100_000),
    ])
      expect((await put(good, body)).status, JSON.stringify(body)).toBe(400);
    expect(await saved()).toBe(before);
  });

  test("unknown fields are rejected", async () => {
    const { put, good, saved } = await startServer();
    const before = await saved();
    for (const body of [
      { ...WANTED, extra: 1 },
      { ...WANTED, alerts: { ...WANTED.alerts, extra: 1 } },
      `{"plan":"max","alerts":${JSON.stringify(WANTED.alerts)},"__proto__":{}}`,
    ])
      expect((await put(good, body)).status).toBe(400);
    expect(await saved()).toBe(before);
  });

  test("the file is replaced in one step, also with many changes at once", async () => {
    const { put, good, saved, home } = await startServer();
    const bodies = ["pro", "max", "ultra", "api"].flatMap((plan) =>
      [50, 60, 70].map((limitPercent) => ({
        plan,
        alerts: { ...WANTED.alerts, limitPercent },
      })),
    );
    const done = new AbortController();
    const reader = (async () => {
      let reads = 0;
      while (!done.signal.aborted) {
        // A half-written file would not be a valid config. Windows may refuse a read.
        const text = await saved().catch(() => null);
        if (text !== null && text !== "")
          expect(parseConfig(JSON.parse(text))).not.toBeNull();
        reads += 1;
      }
      return reads;
    })();
    const replies = await Promise.all(bodies.map((body) => put(good, body)));
    done.abort();
    expect(await reader).toBeGreaterThan(0);
    expect(replies.some(({ status }) => status === 204)).toBe(true);
    expect(parseConfig(JSON.parse(await saved()))).not.toBeNull();
    const names = await readdir(join(home, ".tracedeck"));
    expect(names.filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  test("nothing else can be written", async () => {
    const { put, good, send } = await startServer();
    for (const path of [
      "/",
      "/api/summary",
      "/api/sessions/session-1",
      "/api/config/",
      "/api/config/../summary",
      "/api/Config",
    ])
      expect((await put(good, WANTED, path)).status, path).toBe(405);
    for (const method of ["POST", "DELETE", "PATCH"]) {
      const reply = await send("/api/config", good, method, "{}");
      expect(reply.status).toBe(405);
      expect(reply.headers.allow).toBe("GET, HEAD, PUT");
    }
  });
});
