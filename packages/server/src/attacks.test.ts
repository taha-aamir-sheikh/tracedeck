import { connect } from "node:net";
import { MONDAY, promptRow, toLog } from "@tracedeck/core/fixtures";
import { describe, expect, test } from "vitest";
import { startHarness, type Reply } from "./testing/harness.js";

const PRIVATE_PROMPT = "Plan the surprise for Robin";
const start = () =>
  startHarness(
    toLog([promptRow("p1", MONDAY, PRIVATE_PROMPT)]),
    () => MONDAY + 1000,
  );
type Server = Awaited<ReturnType<typeof start>>;

/** Sends exactly these bytes and gives everything that comes back. */
const raw = ({ server }: Server, text: string): Promise<string> =>
  new Promise((resolve, reject) => {
    let received = "";
    const socket = connect(server.address.port, "127.0.0.1", () => {
      socket.end(text);
    });
    socket.on("data", (data) => (received += data.toString()));
    socket.on("error", reject);
    socket.on("close", () => {
      resolve(received);
    });
  });

describe("Host header", () => {
  test("only the two exact local names get in", async () => {
    const { send, server, cookie } = await start();
    const { port } = server.address;
    const ask = async (host: string): Promise<number> =>
      (await send("/api/summary", { cookie, host })).status;
    expect(await ask(`127.0.0.1:${port}`)).toBe(200);
    expect(await ask(`localhost:${port}`)).toBe(200);
    for (const host of [
      "127.0.0.1",
      "localhost",
      `127.0.0.1:${port + 1}`,
      `127.0.0.1:0${port}`,
      `LOCALHOST:${port}`,
      `localhost.:${port}`,
      `127.0.0.1.:${port}`,
      `[::1]:${port}`,
      `[::ffff:127.0.0.1]:${port}`,
      `0.0.0.0:${port}`,
      `0:${port}`,
      `127.1:${port}`,
      `127.0.0.2:${port}`,
      `2130706433:${port}`,
      `0x7f000001:${port}`,
      `0x7f.0.0.1:${port}`,
      `017700000001:${port}`,
      `127.0.0.1:${port}.evil.com`,
      `evil.com:${port}`,
      `localhost.evil.com:${port}`,
      `127.0.0.1.nip.io:${port}`,
      `user@127.0.0.1:${port}`,
      `127.0.0.1:${port},evil.com`,
    ])
      expect(await ask(host), host).toBe(403);
  });

  test("a missing, empty or doubled Host gets nothing", async () => {
    const harness = await start();
    const own = `127.0.0.1:${harness.server.address.port}`;
    const cookie = `Cookie: ${harness.cookie}`;
    for (const request of [
      `GET /api/summary HTTP/1.1\r\n${cookie}\r\n\r\n`,
      `GET /api/summary HTTP/1.0\r\n${cookie}\r\n\r\n`,
      `GET /api/summary HTTP/1.1\r\nHost:\r\n${cookie}\r\n\r\n`,
      `GET /api/summary HTTP/1.1\r\nHost: evil.com\r\nHost: ${own}\r\n${cookie}\r\n\r\n`,
    ])
      expect(await raw(harness, request)).toMatch(/^HTTP\/1\.1 40[03] /);
  });

  test("a whole address in the request line reaches nothing", async () => {
    const harness = await start();
    const own = `127.0.0.1:${harness.server.address.port}`;
    for (const target of [
      `http://${own}/api/sessions`,
      "http://evil.com/",
      `//${own}/api/sessions`,
    ]) {
      const reply = await raw(
        harness,
        `GET ${target} HTTP/1.1\r\nHost: ${own}\r\nCookie: ${harness.cookie}\r\nConnection: close\r\n\r\n`,
      );
      expect(reply).toMatch(/^HTTP\/1\.1 404 /);
    }
  });
});

describe("Origin header", () => {
  test("every origin but our own gets 403, for reading and writing", async () => {
    const { send, server, cookie } = await start();
    const { port } = server.address;
    const csrf = await csrfOf(await send("/api/config", { cookie }));
    for (const origin of [
      "null",
      "",
      `https://127.0.0.1:${port}`,
      `http://127.0.0.1:${port + 1}`,
      "http://127.0.0.1",
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}.evil.com`,
      `http://127.0.0.1:${port}/`,
      `http://evil.com#http://127.0.0.1:${port}`,
      `http://a.127.0.0.1:${port}`,
      `HTTP://127.0.0.1:${port}`,
      "file://",
      "chrome-extension://abcdefghijklmnop",
    ]) {
      const headers = { cookie, origin, "x-tracedeck-csrf": csrf };
      expect((await send("/api/summary", headers)).status, origin).toBe(403);
      const write = await send("/api/config", headers, "PUT", CONFIG);
      expect(write.status, origin).toBe(403);
    }
  });
});

const CONFIG = JSON.stringify({
  plan: "max",
  alerts: {
    limitOn: true,
    limitPercent: 50,
    paceOn: true,
    paceMultiple: 2,
    notify: false,
  },
});
const csrfOf = ({ body }: Reply): Promise<string> =>
  Promise.resolve((JSON.parse(body) as { csrf: string }).csrf);

describe("other pages on this computer", () => {
  test("a page on another local port cannot use the cookie", async () => {
    const { send, cookie } = await start();
    const ask = async (site: string): Promise<number> =>
      (await send("/api/sessions", { cookie, "sec-fetch-site": site })).status;
    for (const site of ["same-site", "cross-site", "", "Same-Origin", "x"])
      expect(await ask(site), site).toBe(403);
    expect(await ask("same-origin")).toBe(200);
    expect(await ask("none")).toBe(200);
  });
});

describe("forged config writes", () => {
  test("what an HTML form can send never works", async () => {
    const { send, cookie, server } = await start();
    const csrf = await csrfOf(await send("/api/config", { cookie }));
    const own = { cookie, origin: server.origin };
    for (const type of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
    ]) {
      const headers = { ...own, "content-type": type };
      // Forms can only GET and POST, and can set no header of their own.
      const post = await send("/api/config", headers, "POST", CONFIG);
      expect(post.status).toBe(405);
      const put = await send("/api/config", headers, "PUT", CONFIG);
      expect(put.status).toBe(403);
    }
    const headers = { ...own, "x-tracedeck-csrf": csrf };
    for (const body of [
      `plan=max&csrf=${csrf}`,
      `--x\r\nContent-Disposition: form-data; name="plan"\r\n\r\nmax\r\n--x--`,
    ])
      expect((await send("/api/config", headers, "PUT", body)).status).toBe(
        400,
      );
  });

  test("a method override, a query or another server's token do not help", async () => {
    const [one, other] = await Promise.all([start(), start()]);
    const { send, cookie, server } = one;
    const csrf = await csrfOf(await send("/api/config", { cookie }));
    const foreign = await csrfOf(await other.get("/api/config"));
    const own = { cookie, origin: server.origin };
    const override = { ...own, "x-http-method-override": "PUT" };
    expect((await send("/api/config", override, "POST", CONFIG)).status).toBe(
      405,
    );
    for (const token of [foreign, "", csrf.slice(1), `${csrf}, ${csrf}`]) {
      const headers = { ...own, "x-tracedeck-csrf": token };
      expect((await send("/api/config", headers, "PUT", CONFIG)).status).toBe(
        403,
      );
    }
    const inQuery = `/api/config?x-tracedeck-csrf=${csrf}&csrf=${csrf}`;
    expect((await send(inQuery, own, "PUT", CONFIG)).status).toBe(403);
    expect(foreign).not.toBe(csrf);
  });

  test("a preflight from another site gets no permission", async () => {
    const { send } = await start();
    const reply = await send(
      "/api/config",
      {
        origin: "https://evil.com",
        "access-control-request-method": "PUT",
        "access-control-request-headers": "x-tracedeck-csrf",
      },
      "OPTIONS",
    );
    expect(reply.status).toBe(403);
    expect(Object.keys(reply.headers).join()).not.toContain("access-control");
  });
});

describe("what a stranger learns", () => {
  test("without the cookie, live updates and every page say the same", async () => {
    const { send, server } = await start();
    const cookies: Record<string, string>[] = [
      {},
      { cookie: `tracedeck_${server.address.port}=${"0".repeat(64)}` },
      { cookie: `tracedeck_${server.address.port + 1}=x` },
    ];
    const replies = await Promise.all(
      [
        "/",
        "/api/live",
        "/api/sessions",
        "/api/sessions/none",
        "/nope",
      ].flatMap((path) => cookies.map((headers) => send(path, headers))),
    );
    expect(new Set(replies.map(({ status }) => status))).toEqual(
      new Set([401]),
    );
    expect(new Set(replies.map(({ body }) => body)).size).toBe(1);
  });

  test("errors never show a stack, a path or log text", async () => {
    const harness = await start();
    const { send, get, cookie, home } = harness;
    const own = `Host: 127.0.0.1:${harness.server.address.port}\r\nCookie: ${cookie}\r\n`;
    // An unknown page gets the same fixed page as the start, which says so itself.
    expect((await get("/nope")).body).toBe((await get("/")).body);
    const bodies = [
      ...(
        await Promise.all([
          get("/api/nope"),
          get("/api/sessions/nope"),
          get("/api/sessions/%00"),
          get("/api/sessions/%E0%A4%A"),
          get("/api/summary?days=-1"),
          get("/api/summary?days=%00"),
          get(`/api/summary?days=${"9".repeat(5000)}`),
          send("/", { cookie }, "DELETE"),
          send("/", {}),
          send("/", { host: "x" }),
        ])
      ).map(({ body }) => body),
      await raw(harness, `GET / HTTP/9.9\r\n${own}\r\n`),
      await raw(harness, `GET /\0 HTTP/1.1\r\n${own}\r\n`),
      await raw(
        harness,
        `GET / HTTP/1.1\r\n${own}X: ${"a".repeat(99_999)}\r\n\r\n`,
      ),
      await raw(
        harness,
        `PUT /api/config HTTP/1.1\r\n${own}Content-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n`,
      ),
    ];
    for (const body of bodies) {
      expect(body).not.toMatch(/\bat .+:\d+:\d+|node:|\.[jt]s\b|Error:/);
      expect(body).not.toContain(home);
      expect(body).not.toContain(PRIVATE_PROMPT);
    }
    expect((await get("/api/summary")).status).toBe(200);
  });
});
