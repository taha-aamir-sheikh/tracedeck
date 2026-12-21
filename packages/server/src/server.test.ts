import { appendFile } from "node:fs/promises";
import { request } from "node:http";
import { connect } from "node:net";
import {
  HOUR,
  MONDAY,
  promptRow,
  replyRow,
  resultRow,
  SECRETS,
  toLog,
  toolRow,
  type Row,
} from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import type { SessionReplay } from "./api.js";
import { LINK_MS } from "./server.js";
import { SIGN_IN_PAGE_CSP } from "./signInPages.js";
import { startHarness, type Harness } from "./testing/harness.js";

const NOW = MONDAY + HOUR;
const now = (): number => NOW;
const start = (rows: readonly Row[] = [promptRow("p1", MONDAY, "hi")]) =>
  startHarness(toLog(rows), now);

const API = [
  "/api/summary",
  "/api/projects",
  "/api/windows",
  "/api/limits",
  "/api/sessions",
  "/api/sessions/session-1",
  "/api/daily",
  "/api/secrets",
  "/api/config",
];

/** Opens the live stream and gives what arrives until `isDone`. */
async function listen(
  { server, cookie }: Harness,
  isDone: (received: string) => boolean,
  onOpen?: () => Promise<void>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const { port } = server.address;
    const path = "/api/live";
    request({ host: "127.0.0.1", port, path, headers: { cookie } }, (live) => {
      let received = "";
      live.setEncoding("utf8");
      live.on("data", (chunk: string) => {
        received += chunk;
        if (!isDone(received)) return;
        live.destroy();
        resolve(received);
      });
      live.on("error", reject);
      onOpen?.().catch(reject);
    })
      .on("error", reject)
      .end();
  });
}

describe("who may connect", () => {
  test("a request with Host: evil.com gets 403", async () => {
    const { send, cookie, server } = await start();
    const { port } = server.address;
    for (const host of [
      "evil.com",
      `evil.com:${port}`,
      "127.0.0.1",
      "127.0.0.1:1",
      `127.0.0.1.evil.com:${port}`,
    ]) {
      expect((await send("/", { cookie, host })).status).toBe(403);
    }
    const local = await send("/", { cookie, host: `localhost:${port}` });
    expect(local.status).toBe(200);
  });

  test("a request with Origin: https://evil.com gets 403", async () => {
    const { send, cookie, server } = await start();
    for (const origin of ["https://evil.com", "null", "http://127.0.0.1:1"]) {
      const reply = await send("/api/summary", { cookie, origin });
      expect(reply.status).toBe(403);
      expect(reply.headers["access-control-allow-origin"]).toBeUndefined();
    }
    const own = { cookie, origin: server.origin };
    expect((await send("/api/summary", own)).status).toBe(200);
  });

  test("no token or cookie gets 401, and a valid token sets a cookie and opens the dashboard", async () => {
    const { send, server } = await start();
    const name = `tracedeck_${server.address.port}`;
    const bad = "0".repeat(64);
    for (const path of ["/", "/app.js", "/api/live", `/?t=${bad}`, "/?t="])
      expect((await send(path)).status).toBe(401);
    for (const cookie of [`${name}=${bad}`, `${name}=`, "other=1"])
      expect((await send("/api/summary", { cookie })).status).toBe(401);

    const signIn = server.newSignInUrl().slice(server.origin.length);
    expect(signIn).toMatch(/^\/\?t=[0-9a-f]{64}$/);
    const reply = await send(signIn);
    expect(reply.status).toBe(200);
    expect(reply.body).toContain('http-equiv="refresh" content="0;url=/"');
    const [set = ""] = reply.headers["set-cookie"] ?? [];
    expect(set).toMatch(
      /^tracedeck_\d+=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/$/,
    );
    const cookie = `other=1; ${set.split(";")[0] ?? ""}`;
    expect((await send("/", { cookie })).body).toContain('<div id="root">');
  });

  test("a sign-in link works once, and is not the session token", async () => {
    const { send, server, cookie } = await start();
    const signIn = server.newSignInUrl().slice(server.origin.length);
    expect(cookie).not.toContain(signIn.slice("/?t=".length));
    expect((await send(signIn)).status).toBe(200);
    expect((await send(signIn)).status).toBe(401);
    // Going back in a browser that is signed in must not fail, nor leave the link there.
    const again = await send(signIn, { cookie });
    expect([again.status, again.headers.location]).toEqual([303, "/"]);
    expect(again.headers["set-cookie"]).toBeUndefined();
    const next = server.newSignInUrl().slice(server.origin.length);
    expect(next).not.toBe(signIn);
    expect((await send(next)).status).toBe(200);
  });

  test("a link expires after 2 minutes, and a new one ends the one before", async () => {
    let time = MONDAY;
    const { send, server } = await startHarness("", () => time);
    const path = (): string =>
      server.newSignInUrl().slice(server.origin.length);
    const old = path();
    const used = path();
    expect((await send(old)).status).toBe(401);
    time += LINK_MS - 1;
    expect((await send(used)).status).toBe(200);
    const late = path();
    time += LINK_MS;
    expect((await send(late)).status).toBe(401);
  });

  test("only the page of a valid link may be opened from a file", async () => {
    const { send, server, cookie } = await start();
    const fromFile = {
      "sec-fetch-site": "cross-site",
      "sec-fetch-dest": "document",
    };
    const path = server.newSignInUrl().slice(server.origin.length);
    const framed = { ...fromFile, "sec-fetch-dest": "iframe" };
    expect((await send(path, framed)).status).toBe(403);
    expect((await send("/", { ...fromFile, cookie })).status).toBe(403);
    expect((await send(`/?t=${"0".repeat(64)}`, fromFile)).status).toBe(403);
    const evil = { ...fromFile, host: "evil.com" };
    expect((await send(path, evil)).status).toBe(403);
    expect((await send(path, fromFile)).status).toBe(200);
  });

  test("the blocked page is styled and tells no data, name or version", async () => {
    const { send, home } = await start();
    const { body, headers, status } = await send("/sessions");
    expect(status).toBe(401);
    expect(headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(headers["content-security-policy"]).toMatch(
      /style-src 'sha256-[\w+/=]+'; font-src 'self'/,
    );
    expect(body).toContain(
      "This page needs the sign-in link from your terminal. Each link works once.",
    );
    expect(body).toMatch(/<code>tracedeck open --port \d+<\/code>/);
    expect(body).not.toMatch(/shop|session-1|\d+\.\d+\.\d+|<script/);
    expect(body).not.toContain(home);
  });

  test("POST, PUT, DELETE and other methods get 405", async () => {
    const { send, cookie } = await start();
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
      const reply = await send("/api/summary", { cookie }, method);
      expect(reply.status).toBe(405);
      expect(reply.headers.allow).toBe("GET, HEAD");
    }
    const head = await send("/api/summary", { cookie }, "HEAD");
    expect(head).toMatchObject({ status: 200, body: "" });
    expect((await send("/api/live", { cookie }, "HEAD")).status).toBe(200);
  });

  test("path traversal gets 404", async () => {
    const { get } = await start();
    for (const path of [
      "/../",
      "/../package.json",
      "/../../package.json",
      "/%2e%2e/package.json",
      "/%2e%2e%2fpackage.json",
      "/%252e%252e/package.json",
      "/..%5cpackage.json",
      "/..\\..\\package.json",
      "/app.js/../../server.js",
      "/./app.js",
      "//app.js",
      "/C:/Windows/win.ini",
      "/tsconfig.tsbuildinfo",
      "/api/sessions/..%2f..%2fpackage.json",
      "/api/sessions/%",
    ]) {
      expect((await get(path)).status, path).toBe(404);
    }
    for (const path of ["/", "/app.js", "/index.css"])
      expect((await get(path)).status, path).toBe(200);
  });

  test("every page of the dashboard opens from its own address", async () => {
    const { get, send } = await start();
    for (const path of ["/sessions", "/sessions/a-1_b", "/limits", "/shield"]) {
      const { status, headers, body } = await get(path);
      expect(status, path).toBe(200);
      expect(headers["content-type"]).toContain("text/html");
      expect(body).toContain('<div id="root">');
      expect((await send(path)).status).toBe(401);
    }
    for (const path of [
      "/sessions/",
      "/sessions/a/b",
      "/sessions/..",
      "/other",
    ]) {
      const { status, headers, body } = await get(path);
      expect(status, path).toBe(404);
      expect(headers["content-type"]).toContain("text/html");
      expect(body).toContain('<div id="root">');
    }
    expect((await get("/api/nope")).body).toBe("Not found");
  });

  test("the server listens on 127.0.0.1 only", async () => {
    const { server } = await start();
    expect(server.address).toMatchObject({
      address: "127.0.0.1",
      family: "IPv4",
    });
  });

  test("a busy port falls back to a free one", async () => {
    const first = await start();
    const { port } = first.server.address;
    const second = await startHarness("", now, port);
    expect(second.server.address.port).not.toBe(port);
    expect((await second.get("/")).status).toBe(200);
  });
});

describe("what it sends", () => {
  const CSP =
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'";

  test("security headers are on every response", async () => {
    const { send, server, cookie } = await start();
    const signIn = server.newSignInUrl().slice(server.origin.length);
    const replies = [
      ...(await Promise.all(
        [
          "/",
          "/app.js",
          "/nope",
          "/api/nope",
          "/api/summary?days=x",
          ...API,
        ].map((path) => send(path, { cookie })),
      )),
      await send("/api/live", { cookie }, "HEAD"),
      await send("/", { cookie, host: "evil.com" }),
      await send("/", { cookie }, "POST"),
      await send("/", { cookie, expect: "something" }),
      await send(`/?t=${"0".repeat(64)}`, { cookie }),
    ];
    const signInPages = [await send("/"), await send(signIn)];
    expect(new Set(replies.map(({ status }) => status))).toEqual(
      new Set([200, 303, 400, 403, 404, 405]),
    );
    for (const { headers } of replies) {
      expect(headers).toMatchObject({
        "content-security-policy": CSP,
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
        "cross-origin-resource-policy": "same-origin",
        "cross-origin-opener-policy": "same-origin",
      });
      expect(Object.keys(headers).join()).not.toContain("access-control");
    }
    for (const { headers } of signInPages) {
      expect(headers).toMatchObject({
        "content-security-policy": SIGN_IN_PAGE_CSP,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
      });
      expect(SIGN_IN_PAGE_CSP).not.toContain("'unsafe-inline'");
    }
  });

  test.each(["nonsense\r\n\r\n", "GET / HTTP/1.1\r\n\r\n"])(
    "security headers are on the reply to the broken request %j",
    async (raw) => {
      const { server } = await start();
      const reply = await new Promise<string>((resolve, reject) => {
        let received = "";
        const socket = connect(server.address.port, "127.0.0.1", () => {
          socket.end(raw);
        });
        socket.on("data", (data) => (received += data.toString()));
        socket.on("error", reject);
        socket.on("close", () => {
          resolve(received);
        });
      });
      expect(reply).toMatch(/^HTTP\/1\.1 40[03] /);
      expect(reply).toContain(CSP);
      expect(reply).toContain("no-referrer");
    },
  );

  test.each(SECRETS)(
    "every API response hides the $name",
    async ({ text, secret, type }) => {
      const at = MONDAY + HOUR - 60_000;
      const place = { cwd: `/work/${text}`, attributionPlugin: text };
      const { get, ...rest } = await start([
        promptRow("p1", at, text, place),
        replyRow("r1", at, "m1", {
          ...place,
          message: {
            id: "m1",
            model: text,
            content: [{ type: "text", text }],
            usage: {},
          },
        }),
        toolRow("t1", at, "tool-1", "Edit", { file_path: text, content: text }),
        resultRow("e1", at, "tool-1", true, {
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "tool-1",
                is_error: true,
                content: text,
              },
            ],
          },
        }),
        toolRow("t2", at, "tool-2", text, { command: text }),
        {
          ...replyRow("l1", at, "m3"),
          error: "rate_limit",
          isApiErrorMessage: true,
          quotaLimits: { rateLimitType: text, resetsAt: 0 },
        },
      ]);
      const bodies = await Promise.all(API.map(async (path) => get(path)));
      const live = await listen({ get, ...rest }, (received) =>
        received.includes("event: running"),
      );
      const all = [...bodies.map(({ body }) => body), live];
      for (const body of all) {
        expect(body).not.toContain(secret);
        expect(body).not.toContain(JSON.stringify(secret).slice(1, -1));
      }
      expect(bodies[5]?.body).toContain(`[hidden:${type}]`);
      expect(live).toContain(`[hidden:${type}]`);
      expect(bodies.map(({ status }) => status)).toEqual(API.map(() => 200));
    },
  );

  test("a search cannot confirm a hidden secret", async () => {
    const { text, secret } = SECRETS[1] ?? { text: "", secret: "" };
    const { get } = await start([
      promptRow("p1", MONDAY, "hi", { cwd: `/work/${text}` }),
    ]);
    const found = async (q: string): Promise<number> => {
      const { body } = await get(`/api/sessions?q=${encodeURIComponent(q)}`);
      return (JSON.parse(body) as { sessions: unknown[] }).sessions.length;
    };
    expect(await found("SESSION-1")).toBe(1);
    expect(await found("nothing")).toBe(0);
    expect(await found(secret)).toBe(0);
  });

  test("sessions are titled by their first prompt, and searched by it", async () => {
    const { get } = await start([
      promptRow("p1", MONDAY, "Fix the cart total"),
      promptRow("p2", MONDAY + 1, "Now add a test"),
    ]);
    const list = async (query: string): Promise<unknown> => {
      const { body } = await get(`/api/sessions?${query}`);
      return (JSON.parse(body) as { sessions: unknown }).sessions;
    };
    const row = { title: "Fix the cart total", project: "shop" };
    expect(await list("q=CART")).toMatchObject([row]);
    expect(await list("q=add+a+test")).toEqual([]);
    expect(await list("project=shop&days=today")).toMatchObject([row]);
    expect(await list("project=sho")).toEqual([]);
  });

  test("session detail with a huge tool output stays small", async () => {
    const huge = "some output text\n".repeat(300_000);
    const result = (id: string, tool: string, failed: boolean): Row =>
      resultRow(id, MONDAY, tool, failed, {
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: tool,
              is_error: failed,
              content: [{ type: "text", text: huge }],
            },
          ],
        },
      });
    const { get } = await start([
      promptRow("p1", MONDAY, huge),
      toolRow("t1", MONDAY, "tool-1", "Bash", { command: huge }),
      result("r1", "tool-1", false),
      toolRow("t2", MONDAY, "tool-2", "Write", {
        file_path: huge,
        content: huge,
      }),
      result("r2", "tool-2", true),
    ]);
    const { body } = await get("/api/sessions/session-1");
    const { steps } = JSON.parse(body) as SessionReplay;
    expect(steps.map(({ kind }) => kind)).toEqual([
      "prompt",
      "run",
      "edit",
      "error",
    ]);
    for (const { title, text, output } of steps.slice(1)) {
      expect(title.length).toBeLessThanOrEqual(120);
      expect(text.length).toBeLessThanOrEqual(2000);
      const shown = `${output?.head ?? ""}${output?.tail ?? ""}`;
      expect(shown.length).toBeLessThanOrEqual(2000);
    }
    expect(steps[0]?.text).toHaveLength(20_000);
    expect(steps[1]?.output?.hiddenLines).toBe(300_000 - 24);
    expect(steps[2]?.diff).toMatchObject({ added: 300_000 });
    expect(body.length).toBeLessThan(50_000);
  }, 20_000); // It reads 24 MB of text, which is slow on CI.

  test("bad and unknown API requests get 400 and 404", async () => {
    const { get } = await start();
    for (const days of ["0", "1.5", "x", "", "99999"])
      expect((await get(`/api/summary?days=${days}`)).status).toBe(400);
    for (const path of ["/api", "/api/nope", "/api/sessions/nope"])
      expect((await get(path)).status).toBe(404);
  });
});

describe("live updates", () => {
  const promptAt = (id: string, text: string): string =>
    JSON.stringify(promptRow(id, Date.now(), text));

  test("a new log line produces a changed event within 2 seconds", async () => {
    const harness = await startHarness("");
    let appendedAt = 0;
    const received = await listen(
      harness,
      (text) => text.includes("event: changed"),
      async () => {
        appendedAt = performance.now();
        await appendFile(harness.log, `${promptAt("p1", "first task")}\n`);
      },
    );
    expect(performance.now() - appendedAt).toBeLessThan(2000);
    expect(received).toMatch(/event: changed\ndata: \{"at":"[^"]+"\}\n\n/);
    const { body } = await harness.get("/api/sessions");
    expect(body).toContain('"id":"session-1"');
  });

  test("shows running sessions with their current task", async () => {
    const at = Date.now();
    const rows = [
      promptRow("p1", at - 2000, "old task"),
      promptRow("p2", at - 1000, "fix  the\n<b>cart</b>"),
      replyRow("r1", at, "m1"),
    ];
    const harness = await startHarness(toLog(rows));
    const received = await listen(harness, (text) =>
      text.includes("event: running"),
    );
    const data = /event: running\ndata: (.+)\n/.exec(received)?.[1] ?? "";
    expect(JSON.parse(data)).toEqual([
      {
        id: "session-1",
        number: 1,
        project: "shop",
        task: "fix the cart",
        contextTokens: 4310,
        contextFill: 0.00431,
        tokens: {
          input: 10,
          output: 20,
          cacheWrite: 300,
          cacheWrite1h: 200,
          cacheRead: 4000,
        },
        activity: [...Array<number>(14).fill(0), 20],
        startedAt: new Date(at - 2000).toISOString(),
        durationMs: 2000,
        lastActiveAt: new Date(at).toISOString(),
      },
    ]);
  });

  test("leaves out sessions that were quiet for over 2 minutes", async () => {
    const rows = [promptRow("p1", Date.now() - 121_000, "done")];
    const harness = await startHarness(toLog(rows));
    const received = await listen(harness, (text) =>
      text.includes("event: running"),
    );
    expect(received).toContain("event: running\ndata: []\n");
  });
});
