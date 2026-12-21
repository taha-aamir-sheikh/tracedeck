import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onTestFinished } from "vitest";
import { startServer, type LocalServer } from "../server.js";
import { LogStore } from "../store.js";

export interface Reply {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface Harness {
  readonly server: LocalServer;
  readonly log: string;
  readonly home: string;
  readonly cookie: string;
  /** Sends exactly this path, without the clean-up that `fetch` does. */
  readonly send: (
    path: string,
    headers?: Record<string, string>,
    method?: string,
    body?: string,
  ) => Promise<Reply>;
  /** GET with the right cookie. */
  readonly get: (path: string) => Promise<Reply>;
}

export async function startHarness(
  rows: string | Uint8Array,
  now: () => number = Date.now,
  port = 0,
): Promise<Harness> {
  const home = await mkdtemp(join(tmpdir(), "tracedeck-server-"));
  const log = join(
    home,
    ".claude",
    "projects",
    "-work-shop",
    "session-1.jsonl",
  );
  await mkdir(dirname(log), { recursive: true });
  await writeFile(log, rows);
  const store = await LogStore.open({
    home,
    onProgress: () => undefined,
    warn: () => undefined,
  });
  if (!store) throw new Error("No logs");
  const server = await startServer({ store, port, now, timeZone: "UTC" });
  onTestFinished(async () => {
    await server.close();
    await rm(home, { recursive: true, force: true });
  });

  const send: Harness["send"] = (path, headers = {}, method = "GET", body) =>
    new Promise((resolve, reject) => {
      const { port, address: host } = server.address;
      request({ host, port, path, method, headers }, (response) => {
        let received = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (received += chunk));
        response.on("end", () => {
          const { statusCode: status = 0, headers } = response;
          resolve({ status, headers, body: received });
        });
      })
        .on("error", reject)
        .end(body);
    });
  const signIn = await send(server.newSignInUrl().slice(server.origin.length));
  const cookie = signIn.headers["set-cookie"]?.[0]?.split(";")[0] ?? "";
  return {
    server,
    log,
    home,
    cookie,
    send,
    get: (path) => send(path, { cookie }),
  };
}
