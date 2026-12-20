import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { expect, test } from "vitest";

const MAIN = join(import.meta.dirname, "..", "dist", "main.js");
const FAILS_SOON =
  "data:text/javascript,setTimeout(()=>{throw new TypeError('PRIVATE PROMPT')},50)";

test("an unexpected error prints its kind, but not its message or stack", async () => {
  // The status line waits for its input, so it still runs when the error comes.
  const child = spawn(process.execPath, [
    "--import",
    FAILS_SOON,
    MAIN,
    "statusline",
  ]);
  let printed = "";
  child.stdout.on("data", (data: Buffer) => (printed += data.toString()));
  child.stderr.on("data", (data: Buffer) => (printed += data.toString()));
  const [code] = (await once(child, "close")) as [number];
  expect(printed).toBe("TraceDeck stopped after an error (TypeError).\n");
  expect(code).toBe(1);
});
