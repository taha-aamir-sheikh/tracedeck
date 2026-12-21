import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { run, type Environment } from "./run.js";
import { VERSION } from "./version.js";

test("every package has the one version that --version prints", async () => {
  const versions = ["cli", "core", "server", "web"].map((name) => {
    const path = join(import.meta.dirname, "../..", name, "package.json");
    return (JSON.parse(readFileSync(path, "utf8")) as { version: string })
      .version;
  });
  expect(new Set(versions)).toEqual(new Set(["0.1.0"]));
  expect(VERSION).toBe("0.1.0");
  let out = "";
  const env = { out: (text: string) => (out += text) };
  for (const flag of ["--version", "-v"])
    expect(await run([flag], env as unknown as Environment)).toBe(0);
  expect(out).toBe("0.1.00.1.0");
});
