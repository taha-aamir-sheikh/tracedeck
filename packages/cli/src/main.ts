#!/usr/bin/env node
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { readStatusLine, statusLineSetup } from "./statusline.js";

const args = process.argv.slice(2);

async function statusLine(): Promise<void> {
  const text = args.includes("--setup")
    ? statusLineSetup(fileURLToPath(import.meta.url))
    : await readStatusLine(homedir(), process.stdin);
  process.stdout.write(`${text}\n`);
}

async function command(): Promise<void> {
  const [{ run }, { openBrowser }] = await Promise.all([
    import("./run.js"),
    import("./openBrowser.js"),
  ]);
  process.exitCode = await run(args, {
    home: homedir(),
    now: Date.now,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(text),
    showProgress: process.stderr.isTTY,
    openBrowser,
    stopped: () =>
      new Promise((resolve) => {
        for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
          process.once(signal, () => {
            resolve();
          });
      }),
  });
}

// Claude Code waits for the status line, so it skips everything the other commands load.
await (args[0] === "statusline" ? statusLine() : command());
