#!/usr/bin/env node
import { homedir } from "node:os";
import { openBrowser } from "./openBrowser.js";
import { run } from "./run.js";

process.exitCode = await run(process.argv.slice(2), {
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
