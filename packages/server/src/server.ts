import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { BadRequest, CONFIG_PATH, isFirstScreen, readApi } from "./api.js";
import { parseConfig, parseJson } from "./config.js";
import {
  cookieName,
  hasValidCookie,
  isFromThisServer,
  isOwnWrite,
  newToken,
  sameToken,
  SECURITY_HEADERS,
} from "./guard.js";
import { liveEvents } from "./live.js";
import { promptReader } from "./prompts.js";
import { readRunning } from "./running.js";
import { safeJson } from "./safeJson.js";
import type { LogStore } from "./store.js";
import { watchLogs } from "./watch.js";
import { loadWebFiles } from "./webFiles.js";

export const DEFAULT_PORT = 4317;
/** Pages that the dashboard shows itself, so they all load the same HTML. */
const PAGE_PATH = /^\/(?:sessions(?:\/[\w-]+)?|limits|shield)$/;
const LOCAL_ONLY = "127.0.0.1";

export interface ServerOptions {
  readonly store: LogStore;
  readonly port: number;
  readonly now: () => number;
  readonly timeZone: string;
}

export interface LocalServer {
  readonly address: AddressInfo;
  /** Address without the token, safe to show. */
  readonly origin: string;
  /** Address that signs the browser in. It holds the token, so never print it. */
  readonly signInUrl: string;
  close(): Promise<void>;
}

const listen = (server: Server, port: number): Promise<AddressInfo> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: LOCAL_ONLY, port, exclusive: true }, () => {
      server.off("error", reject);
      resolve(server.address() as AddressInfo);
    });
  });

/** Windows reports some ports it keeps for itself as EACCES instead of EADDRINUSE. */
const isTaken = (error: unknown): boolean =>
  error instanceof Error &&
  "code" in error &&
  (error.code === "EADDRINUSE" || error.code === "EACCES");

function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: string | Buffer,
): void {
  response.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
  });
  // Node leaves the body out of answers to HEAD requests by itself.
  response.end(body);
}

const sendText = (
  response: ServerResponse,
  status: number,
  text: string,
): void => {
  send(response, status, "text/plain; charset=utf-8", text);
};

/** A config is far smaller, so anything longer is wrong. */
const MAX_BODY_BYTES = 4096;

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  // Only now, because an answer before the end of the body would not arrive.
  if (size > MAX_BODY_BYTES) throw new BadRequest("The body is too long.");
  return Buffer.concat(chunks).toString("utf8");
}

/** Starts the server on this computer only, on a free port if the given one is taken. */
export async function startServer(
  options: ServerOptions,
): Promise<LocalServer> {
  const { store, now, timeZone } = options;
  const token = newToken();
  const csrf = newToken();
  const webFiles = loadWebFiles();
  const prompts = promptReader(store);

  let firstScreen = Promise.resolve();

  /** The only thing this server ever writes for a page. */
  const writeConfig = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    if (!isOwnWrite(request, csrf)) {
      sendText(response, 403, "Forbidden");
      return;
    }
    const config = parseConfig(parseJson(await readBody(request)));
    if (!config) throw new BadRequest("This is not a valid config.");
    await store.setConfig(config);
    sendText(response, 204, "");
    live.changed();
  };

  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      response.setHeader(name, value);
    if (!isFromThisServer(request, address.port)) {
      sendText(response, 403, "Forbidden");
      return;
    }
    const [path = "", query = ""] = (request.url ?? "").split("?", 2);
    const isWrite = request.method === "PUT" && path === CONFIG_PATH;
    if (!isWrite && request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader(
        "Allow",
        path === CONFIG_PATH ? "GET, HEAD, PUT" : "GET, HEAD",
      );
      sendText(response, 405, "Method not allowed");
      return;
    }
    const params = new URLSearchParams(query);
    if (path === "/" && sameToken(params.get("t"), token)) {
      response.setHeader(
        "Set-Cookie",
        `${cookieName(address.port)}=${token}; HttpOnly; SameSite=Strict; Path=/`,
      );
      response.setHeader("Location", "/");
      sendText(response, 303, "");
      return;
    }
    if (!hasValidCookie(request, address.port, token)) {
      sendText(response, 401, "Open TraceDeck with the link it gave you.");
      return;
    }
    if (isWrite) {
      await writeConfig(request, response);
      return;
    }
    if (path === "/api/live") {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      if (request.method === "HEAD") response.end();
      else live.connect(response);
      return;
    }
    const file = webFiles.get(PAGE_PATH.test(path) ? "/" : path);
    if (file) {
      send(response, 200, file.type, file.body);
      return;
    }
    const gone = new AbortController();
    response.on("close", () => {
      gone.abort();
    });
    const source = {
      store,
      prompts,
      now: now(),
      timeZone,
      csrf,
      gone: gone.signal,
    };
    // A page asks for everything at once, and long calculations would hold up its first screen.
    if (!isFirstScreen(params)) await firstScreen;
    const reading = readApi(source, path, params);
    if (isFirstScreen(params))
      firstScreen = reading.then(
        () => undefined,
        () => undefined,
      );
    const data = await reading;
    if (data === null) sendText(response, 404, "Not found");
    else send(response, 200, "application/json", safeJson(data));
  };

  const handle = (request: IncomingMessage, response: ServerResponse): void => {
    answer(request, response).catch((error: unknown) => {
      if (response.headersSent) response.destroy();
      else if (error instanceof BadRequest)
        sendText(response, 400, error.message);
      else sendText(response, 500, "Something went wrong");
    });
  };

  // Without `requireHostHeader: false`, Node would answer some requests without our headers.
  const server = createServer({ requireHostHeader: false }, handle);
  server.on("checkExpectation", handle);
  server.on("clientError", (_error, socket) => {
    const headers = Object.entries(SECURITY_HEADERS)
      .map(([name, value]) => `${name}: ${value}\r\n`)
      .join("");
    if (socket.writable)
      socket.end(
        `HTTP/1.1 400 Bad Request\r\n${headers}Content-Length: 0\r\nConnection: close\r\n\r\n`,
      );
  });

  const address = await listen(server, options.port).catch((error: unknown) => {
    if (isTaken(error)) return listen(server, 0);
    throw error;
  });
  const live = liveEvents(() => readRunning(store, prompts, now()), now);
  const watcher = watchLogs(store.projects, async () => {
    if (await store.refresh()) live.changed();
  });

  const origin = `http://${LOCAL_ONLY}:${address.port}`;
  return {
    address,
    origin,
    signInUrl: `${origin}/?t=${token}`,
    async close() {
      watcher.close();
      live.close();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
      await store.save();
    },
  };
}
