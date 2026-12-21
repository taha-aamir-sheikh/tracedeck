import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
  BadRequest,
  CONFIG_PATH,
  DISMISS_PATH,
  isFirstScreen,
  readApi,
} from "./api.js";
import { urgentFirst } from "./firstScreen.js";
import { parseConfig, parseJson } from "./config.js";
import { parseDismissRequest } from "./dismissals.js";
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
import { isSameUser } from "./peer.js";
import { promptReader } from "./prompts.js";
import { readRunning } from "./running.js";
import { safeJson } from "./safeJson.js";
import {
  blockedPage,
  SIGN_IN_PAGE_CSP,
  SIGNED_IN_PAGE,
} from "./signInPages.js";
import type { LogStore } from "./store.js";
import { watchLogs } from "./watch.js";
import { loadWebFiles } from "./webFiles.js";

export const DEFAULT_PORT = 4317;
/** Pages that the dashboard shows itself, so they all load the same HTML. */
const PAGE_PATH = /^\/(?:sessions(?:\/[\w-]+)?|limits|shield)$/;
const LOCAL_ONLY = "127.0.0.1";
/** Enough for a browser to start, but a forgotten link is soon worth nothing. */
export const LINK_MS = 2 * 60_000;

/** The command that gets a new sign-in link from the server on this port. */
export const openCommand = (port: number): string =>
  `tracedeck open${port === DEFAULT_PORT ? "" : ` --port ${port}`}`;

export interface ServerOptions {
  readonly store: LogStore;
  readonly port: number;
  readonly now: () => number;
  readonly timeZone: string;
  /** Called when the last sign-in link was used or has expired. */
  readonly onLinkGone?: () => void;
}

export interface LocalServer {
  readonly address: AddressInfo;
  /** Address without the token, safe to show. */
  readonly origin: string;
  /**
   * Gives an address that signs one browser in, once and within 2 minutes. The address
   * before it stops working. It holds a token, so never print it.
   */
  newSignInUrl(): string;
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

const HTML = "text/html; charset=utf-8";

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
  const session = newToken();
  /** The link that works now, if any. */
  let link: { readonly token: string; readonly expiresAt: number } | null =
    null;
  let linkTimer: NodeJS.Timeout | undefined;
  const endLink = (): void => {
    clearTimeout(linkTimer);
    link = null;
    options.onLinkGone?.();
  };
  const csrf = newToken();
  const webFiles = loadWebFiles();
  const prompts = promptReader(store);

  const inOrder = urgentFirst();

  /** The only things this server ever writes for a page, all in ~/.tracedeck. */
  const write = async (
    request: IncomingMessage,
    response: ServerResponse,
    path: string,
  ): Promise<void> => {
    if (!isOwnWrite(request, csrf)) {
      sendText(response, 403, "Forbidden");
      return;
    }
    const body = parseJson(await readBody(request));
    if (path === CONFIG_PATH) {
      const config = parseConfig(body);
      if (!config) throw new BadRequest("This is not a valid config.");
      await store.setConfig(config);
    } else {
      const wanted = parseDismissRequest(body);
      if (!wanted) throw new BadRequest("This is not a valid dismissal.");
      await store.dismissals.set(wanted.id, wanted.reason, now());
    }
    sendText(response, 204, "");
    live.changed();
  };

  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      response.setHeader(name, value);
    const [path = "", query = ""] = (request.url ?? "").split("?", 2);
    const params = new URLSearchParams(query);
    const isSigningIn =
      path === "/" &&
      link !== null &&
      now() < link.expiresAt &&
      sameToken(params.get("t"), link.token);
    if (!isFromThisServer(request, address.port, isSigningIn)) {
      sendText(response, 403, "Forbidden");
      return;
    }
    const isWritable = path === CONFIG_PATH || path === DISMISS_PATH;
    const isWrite = request.method === "PUT" && isWritable;
    if (!isWrite && request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("Allow", isWritable ? "GET, HEAD, PUT" : "GET, HEAD");
      sendText(response, 405, "Method not allowed");
      return;
    }
    const isSignedIn = hasValidCookie(request, address.port, session);
    if (isSigningIn) {
      endLink();
      response.setHeader(
        "Set-Cookie",
        `${cookieName(address.port)}=${session}; HttpOnly; SameSite=Strict; Path=/`,
      );
    }
    if (isSigningIn || !isSignedIn) {
      response.setHeader("Content-Security-Policy", SIGN_IN_PAGE_CSP);
      const page = isSigningIn
        ? SIGNED_IN_PAGE
        : blockedPage(openCommand(address.port));
      send(response, isSigningIn ? 200 : 401, HTML, page);
      return;
    }
    // Also for an old link in a browser that is signed in, so no token stays in the address.
    if (path === "/" && params.has("t")) {
      response.setHeader("Location", "/");
      sendText(response, 303, "");
      return;
    }
    if (isWrite) {
      await write(request, response, path);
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
    // Any other address gets the page, which says that there is nothing here.
    const page = webFiles.get("/");
    if (!path.startsWith("/api/") && page) {
      send(response, 404, page.type, page.body);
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
    // Sending is part of it, or the next calculation would start just before.
    await inOrder(isFirstScreen(params), async () => {
      const data = await readApi(source, path, params);
      if (data === null) sendText(response, 404, "Not found");
      else send(response, 200, "application/json", safeJson(data));
    });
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
  server.on("connection", (socket) => {
    if (!isSameUser(socket)) socket.destroy();
  });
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

  // Without a listener, a failed connection attempt would end the program.
  server.on("error", () => undefined);

  const origin = `http://${LOCAL_ONLY}:${address.port}`;
  return {
    address,
    origin,
    newSignInUrl() {
      clearTimeout(linkTimer);
      link = { token: newToken(), expiresAt: now() + LINK_MS };
      linkTimer = setTimeout(endLink, LINK_MS).unref();
      return `${origin}/?t=${link.token}`;
    },
    async close() {
      clearTimeout(linkTimer);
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
