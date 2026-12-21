#!/usr/bin/env node
// Builds the one npm package "tracedeck" in .pack/ from the built workspace (run `pnpm build` first).
// The core and server packages go inside it as bundled dependencies, so every file keeps the
// place it has in the workspace and the code runs exactly as tested. Prints the tarball's path.
import { execSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, ".pack");
const target = join(out, "tracedeck");
const BUNDLED = ["core", "server"];

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Only what runs: no tests, test helpers, types or source maps. */
const runs = (path) =>
  !path.split(sep).includes("testing") &&
  !/\.test\.|\.d\.ts$|\.map$|[\\/](fixtures|hostile)\.js$/.test(path);

const copyDist = (from, to) => {
  cpSync(join(from, "dist"), join(to, "dist"), {
    recursive: true,
    filter: runs,
  });
};

rmSync(out, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

const cli = readJson(join(root, "packages", "cli", "package.json"));
const { version } = cli;
const inside = Object.fromEntries(
  BUNDLED.map((name) => [`@tracedeck/${name}`, version]),
);
delete cli.private;
writeJson(join(target, "package.json"), {
  ...cli,
  dependencies: inside,
  bundleDependencies: Object.keys(inside),
});
copyDist(join(root, "packages", "cli"), target);
for (const file of ["README.md", "LICENSE"])
  cpSync(join(root, file), join(target, file));

for (const name of BUNDLED) {
  const from = join(root, "packages", name);
  const to = join(target, "node_modules", "@tracedeck", name);
  const manifest = readJson(join(from, "package.json"));
  delete manifest.devDependencies;
  delete manifest.scripts;
  // The workspace protocol means nothing outside this repository.
  if (manifest.dependencies)
    manifest.dependencies = Object.fromEntries(
      Object.keys(manifest.dependencies).map((dependency) => [
        dependency,
        version,
      ]),
    );
  mkdirSync(to, { recursive: true });
  writeJson(join(to, "package.json"), manifest);
  copyDist(from, to);
}
cpSync(
  join(root, "packages", "core", "pricing.json"),
  join(target, "node_modules", "@tracedeck", "core", "pricing.json"),
);

// A fixed command, as Windows starts npm through a shell. Relative, as shells split paths with spaces.
const [packed] = JSON.parse(
  execSync("npm pack --json --pack-destination ..", {
    cwd: target,
    encoding: "utf8",
  }),
);
console.log(
  `${join(out, packed.filename)} (${packed.entryCount} files, ${Math.round(packed.size / 1024)} kB packed, ${Math.round(packed.unpackedSize / 1024)} kB unpacked)`,
);
