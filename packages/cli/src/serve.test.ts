import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { LINK_MS } from "@tracedeck/server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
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
const urlIn = async (file: string): Promise<string> =>
  /url=(http:[^"]+)/.exec(await readFile(file, "utf8"))?.[1] ?? "";
const statusOf = async (url: string): Promise<number> =>
  (await fetch(url, { redirect: "manual" })).status;
const isGone = (file: string) =>
  vi.waitFor(() => {
    expect(existsSync(file)).toBe(false);
  }, 10_000);

/** Who may open a file or folder, by the fixed ids of Windows, which are the same in every language. */
function readersOf(file: string): string[] {
  // .NET instead of Get-Acl, whose module may not load on build machines. Errors end the script.
  const script =
    "$ErrorActionPreference = 'Stop'; $p = $env:LINK_FILE; $acl = if ([IO.Directory]::Exists($p)) { [IO.Directory]::GetAccessControl($p) } else { [IO.File]::GetAccessControl($p) }; $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }; [Security.Principal.WindowsIdentity]::GetCurrent().User.Value";
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8", env: { ...process.env, LINK_FILE: file } },
  )
    .trim()
    .split(/\s+/);
}

describe("tracedeck without a command", () => {
  test("opens a private link file, which is gone once the link is used", async () => {
    let opened = "";
    let token = "";
    const code = await run(
      [],
      environment({
        openBrowser: (file) => {
          opened = file;
          return Promise.resolve(true);
        },
        stopped: async () => {
          const url = await urlIn(opened);
          token = url.split("=")[1] ?? "";
          expect(url.startsWith(`${origin()}/?t=`)).toBe(true);
          expect(await statusOf(url)).toBe(200);
          await isGone(opened);
          expect(await statusOf(url)).toBe(401);
        },
      }),
    );
    expect(code).toBe(0);
    expect(dirname(opened)).toBe(join(home, ".tracedeck"));
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(out).not.toContain("?t=");
    expect(out).not.toContain(token);
    await expect(fetch(origin())).rejects.toThrow();
  });

  test("tracedeck open gives a fresh link without a restart", async () => {
    let first = "";
    let again = "";
    const code = await run(
      [],
      environment({
        openBrowser: (file) => {
          first = file;
          return Promise.resolve(true);
        },
        stopped: async () => {
          expect(await statusOf(await urlIn(first))).toBe(200);
          await isGone(first);
          const port = new URL(origin()).port;
          const opened = await run(
            ["open", "--port", port],
            environment({
              openBrowser: async (file) => {
                again = await urlIn(file);
                return true;
              },
            }),
          );
          expect(opened).toBe(0);
          expect(again.startsWith(`${origin()}/?t=`)).toBe(true);
          expect(await statusOf(again)).toBe(200);
          expect(out).not.toContain(again.split("=")[1]);
        },
      }),
    );
    expect(code).toBe(0);
  });

  test("tracedeck open --print-link prints a fresh link with a warning, only when asked", async () => {
    const code = await run(
      [],
      environment({
        stopped: async () => {
          const port = new URL(origin()).port;
          out = "";
          const opened = await run(
            ["open", "--port", port, "--print-link"],
            environment({
              openBrowser: () => Promise.reject(new Error("must not open")),
            }),
          );
          expect(opened).toBe(0);
          expect(out).toMatch(/^Anyone who can see this terminal can use/);
          const printed = /http:\S+/.exec(out)?.[0] ?? "";
          expect(printed.startsWith(`${origin()}/?t=`)).toBe(true);
          expect(await statusOf(printed)).toBe(200);
          expect(await statusOf(printed)).toBe(401);
        },
      }),
    );
    expect(code).toBe(0);
    expect(await run(["--print-link"], environment({}))).toBe(2);
  });

  test("tracedeck open says so when nothing runs", async () => {
    const free = createServer().listen(0, "127.0.0.1");
    await once(free, "listening");
    const { port } = free.address() as AddressInfo;
    free.close();
    await once(free, "close");
    expect(await run(["open", "--port", String(port)], environment({}))).toBe(
      1,
    );
    expect(out).toContain("is not running");
  });

  test("--no-open only saves the link, and stopping deletes it", async () => {
    let path = "";
    const code = await run(
      ["--no-open"],
      environment({
        openBrowser: () => Promise.reject(new Error("must not open")),
        stopped: async () => {
          path = /saved in (.+)/.exec(out)?.[1] ?? "";
          const token = (await urlIn(path)).split("=")[1] ?? "";
          expect(token).toHaveLength(64);
          expect(out).not.toContain(token);
        },
      }),
    );
    expect(code).toBe(0);
    expect(path).toContain(join(home, ".tracedeck"));
    expect(existsSync(path)).toBe(false);
  });

  test(
    "the link file and its folder are for their owner only, even if the folder was open to all",
    { timeout: 30_000 },
    async () => {
      const folder = join(home, ".tracedeck");
      await mkdir(folder, { mode: 0o755 });
      if (process.platform === "win32")
        execFileSync("icacls.exe", [folder, "/grant", "*S-1-1-0:(OI)(CI)R"]);
      else await chmod(folder, 0o755);
      await run(
        ["--no-open"],
        environment({
          stopped: async () => {
            const path = /saved in (.+)/.exec(out)?.[1] ?? "";
            expect(dirname(path)).toBe(folder);
            if (process.platform !== "win32") {
              expect((await stat(path)).mode & 0o777).toBe(0o600);
              expect((await stat(folder)).mode & 0o777).toBe(0o700);
              return;
            }
            for (const file of [path, folder]) {
              const readers = readersOf(file);
              const user = readers.pop() ?? "";
              // The system, administrators and "owner rights" are the owner's own computer.
              const trusted = ["S-1-5-18", "S-1-5-32-544", "S-1-3-4", user];
              expect(readers.length).toBeGreaterThan(0);
              for (const id of readers) expect(trusted, file).toContain(id);
            }
          },
        }),
      );
    },
  );

  test("an unused link is deleted after 2 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    await run(
      ["--no-open"],
      environment({
        stopped: async () => {
          const path = /saved in (.+)/.exec(out)?.[1] ?? "";
          const url = await urlIn(path);
          vi.advanceTimersByTime(LINK_MS);
          vi.useRealTimers();
          await isGone(path);
          expect(await statusOf(url)).toBe(401);
        },
      }),
    );
  });

  test("saves the link too when the browser cannot be opened", async () => {
    await run([], environment({ openBrowser: () => Promise.resolve(false) }));
    expect(out).toContain("To sign in, open the private link saved in");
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
      `link-${usedPort}.html`,
      `link-${freePort}.html`,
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
    const own = `link-${new URL(origin()).port}.html`;
    expect(during.filter((name) => name.startsWith("link-")).sort()).toEqual(
      [`link-${usedPort}.html`, "link-notes.txt", own].sort(),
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
          await writeFile(join(folder, `link-${port}.html`), "old");
          await removeStaleLinks(folder, Number(port));
          left = await readdir(folder);
        },
      }),
    );
    expect(left.filter((name) => name.startsWith("link-"))).toEqual([]);
  });
});

describe("tracedeck open", () => {
  test(
    "gets a new link from a running TraceDeck",
    { timeout: 20_000 },
    async () => {
      const opened: string[] = [];
      const openBrowser = (file: string): Promise<boolean> => {
        opened.push(file);
        return Promise.resolve(true);
      };
      await run(
        [],
        environment({
          openBrowser,
          stopped: async () => {
            const { port } = new URL(origin());
            const first = await urlIn(opened[0] ?? "");
            const again = ["open", "--port", port];
            expect(await run(again, environment({ openBrowser }))).toBe(0);
            const second = await urlIn(opened[1] ?? "");
            expect(second).not.toBe(first);
            expect(await statusOf(first)).toBe(401);
            expect(await statusOf(second)).toBe(200);
            expect(out).not.toContain("?t=");
            expect(await readdir(join(home, ".tracedeck"))).not.toContain(
              `open-${port}.request`,
            );
          },
        }),
      );
    },
  );

  test("says so when no TraceDeck runs on the port", async () => {
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    server.close();
    await once(server, "close");
    expect(await run(["open", "--port", String(port)], environment({}))).toBe(
      1,
    );
    expect(out).toContain(`not running on port ${port}`);
  });
});

test("reads --port, --no-open and --print-link", () => {
  const options = { port: 4317, open: true, printLink: false };
  expect(readOptions([])).toEqual({ command: "serve", ...options });
  expect(readOptions(["--port", "5000", "--no-open"])).toEqual({
    command: "serve",
    ...options,
    port: 5000,
    open: false,
  });
  expect(readOptions(["open", "--port", "5000"])).toEqual({
    command: "open",
    ...options,
    port: 5000,
  });
  expect(readOptions(["open", "--print-link"])).toEqual({
    command: "open",
    ...options,
    open: false,
    printLink: true,
  });
  for (const args of [
    ["open", "now"],
    ["open", "--days", "3"],
    ["--print-link"],
  ])
    expect(() => readOptions(args)).toThrow();
});

test("opens the file with a fixed argument list on every platform", () => {
  expect(openerFor("darwin", "/home/x/link.html")).toEqual([
    "/usr/bin/open",
    ["/home/x/link.html"],
  ]);
  expect(openerFor("linux", "/home/x/link.html")).toEqual([
    "xdg-open",
    ["/home/x/link.html"],
  ]);
  const [command, args] = openerFor("win32", join(home, "a b&c.html"));
  expect(command).toMatch(/C:\\Windows.System32.rundll32\.exe/);
  expect(args[0]).toBe("url.dll,FileProtocolHandler");
  expect(args[1]).toMatch(/^file:\/\/\/.+\/a%20b&c\.html$/);
});
