#!/usr/bin/env node
// Installs the packed tarball like a user would, offline, and checks that it runs: --version,
// a start against made-up logs, a health check and a stop. Then scans every packed file with
// TraceDeck's own secret scanner. Run `node scripts/pack.mjs` first.
//
//   node scripts/smoke-pack.mjs [path/to/tracedeck-x.y.z.tgz]
import { execFileSync, execSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const packs = join(root, ".pack");
const tarball =
  process.argv[2] ??
  join(
    packs,
    readdirSync(packs).find((name) => name.endsWith(".tgz")) ?? "missing.tgz",
  );
const { version } = JSON.parse(
  readFileSync(join(root, "packages", "cli", "package.json"), "utf8"),
);

const check = (ok, what) => {
  if (!ok) throw new Error(`Failed: ${what}`);
  console.log(`ok - ${what}`);
};

const freePort = async () => {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
};

const row = (more) =>
  JSON.stringify({
    sessionId: "session-1",
    cwd: "/work/shop",
    isSidechain: false,
    timestamp: new Date().toISOString(),
    ...more,
  });

const temp = mkdtempSync(join(tmpdir(), "tracedeck-smoke-"));
try {
  const app = join(temp, "app");
  mkdirSync(app);
  // A fixed command, as Windows starts npm through a shell. The paths are ours, quoted for spaces.
  execSync(
    `npm install --offline --no-audit --no-fund --ignore-scripts --prefix "${app}" "${tarball}"`,
    { stdio: "ignore" },
  );
  const installed = join(app, "node_modules", "tracedeck");
  const main = join(installed, "dist", "main.js");

  const shown = execFileSync(process.execPath, [main, "--version"], {
    encoding: "utf8",
  });
  check(shown.includes(version), `--version prints ${version}`);

  const home = join(temp, "home");
  const project = join(home, ".claude", "projects", "-work-shop");
  mkdirSync(project, { recursive: true });
  writeFileSync(
    join(project, "session-1.jsonl"),
    [
      row({
        uuid: "u1",
        type: "user",
        message: { role: "user", content: "Make the totals add up" },
      }),
      row({
        uuid: "u2",
        type: "assistant",
        message: {
          id: "m1",
          model: "claude-opus-5-5",
          content: [],
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      }),
      "",
    ].join("\n"),
  );

  const port = await freePort();
  const server = spawn(
    process.execPath,
    [main, "--no-open", "--port", String(port)],
    {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let said = "";
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk) => (said += chunk));
  const link = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`No link after 30 s:\n${said}`));
    }, 30_000);
    const look = setInterval(() => {
      const path = /saved in (.+)/.exec(said)?.[1]?.trim();
      if (!path) return;
      clearInterval(look);
      clearTimeout(timer);
      resolve(path);
    }, 100);
  });
  const origin = `http://127.0.0.1:${port}`;
  const url = /url=(http:[^"]+)/.exec(readFileSync(link, "utf8"))?.[1] ?? "";
  check(url.startsWith(`${origin}/?t=`), "a private sign-in link is saved");
  check(
    (await fetch(origin)).status === 401,
    "a page without the link is blocked",
  );
  check((await fetch(url)).status === 200, "the link opens the dashboard");
  server.kill();
  await once(server, "exit");
  const after = await fetch(origin).then(
    () => "answered",
    () => "refused",
  );
  check(after === "refused", "the server stops");

  const { maskedSecrets } = await import(
    pathToFileURL(
      join(
        installed,
        "node_modules",
        "@tracedeck",
        "core",
        "dist",
        "secrets.js",
      ),
    ).href
  );
  const files = readdirSync(installed, { recursive: true })
    .map((name) => join(installed, name))
    .filter((path) => statSync(path).isFile() && !path.endsWith(".woff2"));
  // Rules that go by a name such as "secret =" also match the scanner's own code, so only
  // key formats count here, such as ghp_, sk-ant- or AKIA.
  const BY_NAME = new Set(["secret", "auth-header", "connection-password"]);
  const found = files.flatMap((path) =>
    maskedSecrets(readFileSync(path, "utf8"))
      .filter(({ test, type }) => test === null && !BY_NAME.has(type))
      .map(({ type }) => `${type} in ${path.slice(installed.length + 1)}`),
  );
  check(
    found.length === 0,
    `no secrets in ${files.length} packed files ${found.join(", ")}`,
  );
  console.log(`tarball size: ${Math.round(statSync(tarball).size / 1024)} kB`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
