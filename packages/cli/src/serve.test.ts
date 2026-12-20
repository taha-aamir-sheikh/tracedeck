import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readOptions } from "./args.js";
import { removeStaleLinks } from "./linkFile.js";
import { openerFor } from "./openBrowser.js";
import { run, type Environment } from "./run.js";

let home: string;
let out: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "tracedeck-serve-"));
  const folder = join(home, ".claude", "projects", "-work-shop");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "session-1.jsonl"), "");
  out = "";
});
afterEach(() => rm(home, { recursive: true, force: true }));

const environment = (more: Partial<Environment>): Environment => ({
  home,
  now: Date.now,
  timeZone: "UTC",
  out: (text) => (out += `${text}\n`),
  err: (text) => (out += text),
  showProgress: false,
  openBrowser: () => Promise.resolve(true),
  stopped: () => Promise.resolve(),
  ...more,
});

const origin = (): string => /http:\/\/127\.0\.0\.1:\d+/.exec(out)?.[0] ?? "";

describe("tracedeck without a command", () => {
  test("opens the browser on the running server, then stops cleanly", async () => {
    let opened = "";
    const code = await run(
      [],
      environment({
        openBrowser: (url) => {
          opened = url;
          return Promise.resolve(true);
        },
        stopped: async () => {
          const reply = await fetch(opened, { redirect: "manual" });
          expect(reply.status).toBe(303);
        },
      }),
    );
    expect(code).toBe(0);
    expect(opened).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]{64}$/);
    expect(opened.startsWith(`${origin()}/`)).toBe(true);
    expect(out).not.toContain("?t=");
    expect(out).not.toContain(opened.split("=")[1]);
    await expect(fetch(origin())).rejects.toThrow();
  });

  test(
    "--no-open saves a private link instead of printing the token",
    { timeout: 20_000 },
    async () => {
      let path = "";
      const code = await run(
        ["--no-open"],
        environment({
          openBrowser: () => Promise.reject(new Error("must not open")),
          stopped: async () => {
            path = /saved in (.+)/.exec(out)?.[1] ?? "";
            const link = (await readFile(path, "utf8")).trim();
            const open = async (url: string): Promise<number> =>
              (await fetch(url, { redirect: "manual" })).status;
            expect(await open(link)).toBe(303);
            expect(await open(link)).toBe(401);
            await vi.waitFor(async () => {
              const next = (await readFile(path, "utf8")).trim();
              expect(next).not.toBe(link);
              expect(await open(next)).toBe(303);
            }, 10_000);
            expect(out).not.toContain(link.split("=")[1]);
          },
        }),
      );
      expect(code).toBe(0);
      expect(path).toContain(join(home, ".tracedeck"));
      expect(existsSync(path)).toBe(false);
    },
  );

  test("saves the link too when the browser cannot be opened", async () => {
    await run([], environment({ openBrowser: () => Promise.resolve(false) }));
    expect(out).toContain("private link saved in");
  });

  test("deletes links left by a killed server, but not one still in use", async () => {
    const folder = join(home, ".tracedeck");
    await mkdir(folder, { recursive: true });
    const other = createServer().listen(0, "127.0.0.1");
    const gone = createServer().listen(0, "127.0.0.1");
    await Promise.all([once(other, "listening"), once(gone, "listening")]);
    const { port: usedPort } = other.address() as AddressInfo;
    const { port: freePort } = gone.address() as AddressInfo;
    gone.close();
    await once(gone, "close");
    for (const name of [
      `link-${usedPort}.txt`,
      `link-${freePort}.txt`,
      "link-notes.txt",
    ])
      await writeFile(join(folder, name), "old");
    let during: string[] = [];
    await run(
      [],
      environment({
        stopped: async () => {
          during = await readdir(folder);
        },
      }),
    );
    other.close();
    expect(during.filter((name) => name.startsWith("link-")).sort()).toEqual(
      [`link-${usedPort}.txt`, "link-notes.txt"].sort(),
    );
  });

  test("replaces an old link for its own port", async () => {
    const folder = join(home, ".tracedeck");
    let left: string[] = [];
    await run(
      ["--port", "45317"],
      environment({
        stopped: async () => {
          const port = new URL(origin()).port;
          await writeFile(join(folder, `link-${port}.txt`), "old");
          await removeStaleLinks(folder, Number(port));
          left = await readdir(folder);
        },
      }),
    );
    expect(left.filter((name) => name.startsWith("link-"))).toEqual([]);
  });
});

test("reads --port and --no-open", () => {
  expect(readOptions([])).toEqual({ command: "serve", port: 4317, open: true });
  expect(readOptions(["--port", "5000", "--no-open"])).toEqual({
    command: "serve",
    port: 5000,
    open: false,
  });
});

test("opens the browser with a fixed argument list on every platform", () => {
  const url = "http://127.0.0.1:4317/?t=abc";
  expect(openerFor("darwin", url)).toEqual(["/usr/bin/open", [url]]);
  expect(openerFor("linux", url)).toEqual(["xdg-open", [url]]);
  const [command, args] = openerFor("win32", url);
  expect(command).toMatch(/C:\\Windows.System32.cmd\.exe/);
  expect(args).toEqual(["/c", "start", "", url]);
});
