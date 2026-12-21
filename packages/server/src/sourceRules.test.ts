import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, test } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

/** Every source file that ships, by its path inside packages/. */
const SOURCES = new Map(
  readdirSync(join(ROOT, "packages"), { encoding: "utf8" })
    .flatMap((name) =>
      readdirSync(join(ROOT, "packages", name, "src"), {
        recursive: true,
        encoding: "utf8",
      }).map((file) => `${name}/src/${file.split(sep).join("/")}`),
    )
    .filter(
      (path) =>
        /\.tsx?$/.test(path) &&
        !/\.test\.tsx?$|\/testing\/|\/(?:fixtures|hostile)\.ts$/.test(path),
    )
    .map((path) => [path, read(`packages/${path}`)] as const),
);

const filesWith = (pattern: RegExp): string[] =>
  [...SOURCES]
    .filter(([, source]) => pattern.test(source))
    .map(([path]) => path)
    .sort();

/** Files that load one of these modules, except for its types only. */
const filesLoading = (modules: string): string[] =>
  filesWith(
    new RegExp(
      String.raw`(?:^import (?!type )[^;]*from |import\(|require\()\s*["'](?:node:)?(?:${modules})(?:/\w+)?["']`,
      "m",
    ),
  );

test("the search sees the source files", () => {
  expect(SOURCES.size).toBeGreaterThan(60);
  expect(filesLoading("path")).toContain("server/src/webFiles.ts");
});

describe("shipped code", () => {
  test("never runs text as code", () => {
    expect(
      filesWith(
        /\beval\b|\bnew Function\b|\bFunction\(|set(?:Timeout|Interval)\(\s*["'`]/,
      ),
    ).toEqual([]);
    expect(
      filesWith(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/),
    ).toEqual([]);
    expect(filesLoading("vm|worker_threads|inspector|repl")).toEqual([]);
    expect(filesWith(/\bimport\((?!["'])/)).toEqual([]);
    // It loads the price list, a JSON file of its own.
    expect(filesWith(/createRequire|\brequire\(/)).toEqual([
      "core/src/pricing.ts",
    ]);
  });

  test("starts no program but the browser and icacls, and never through a shell", () => {
    expect(filesLoading("child_process|cluster")).toEqual([
      "cli/src/openBrowser.ts",
      "server/src/privateFile.ts",
    ]);
    const opener = SOURCES.get("cli/src/openBrowser.ts") ?? "";
    expect(opener).toContain("import { spawn } from");
    const privateFile = SOURCES.get("server/src/privateFile.ts") ?? "";
    expect(privateFile).toContain("import { execFile } from");
    expect(privateFile).toContain('"icacls.exe"');
    for (const source of [opener, privateFile])
      expect(source).not.toMatch(/shell:\s*true|\bexec\(|execSync/);
  });

  test("uses the network only on this computer", () => {
    expect(
      filesLoading("http|https|http2|net|tls|dgram|dns|undici|ws"),
    ).toEqual(["cli/src/linkFile.ts", "server/src/server.ts"]);
    const server = SOURCES.get("server/src/server.ts") ?? "";
    expect(server.match(/\.listen\(/g)).toHaveLength(1);
    expect(server).not.toMatch(/0\.0\.0\.0|\brequest\(|\bhttp\.get\(/);
    expect(
      filesWith(
        /\bfetch\(|\bEventSource\(|WebSocket|XMLHttpRequest|sendBeacon|RTCPeer/,
      ),
    ).toEqual(["web/src/api.ts", "web/src/config.ts", "web/src/live.tsx"]);
  });

  test("names no outside address", () => {
    for (const [path, source] of SOURCES)
      for (const [address] of source.matchAll(/https?:\/\/[\w.-]+/g))
        expect(address, path).toMatch(/^http:\/\/(?:127\.0\.0\.1|localhost)$/);
  });
});

describe("dependencies", () => {
  interface Package {
    readonly scripts?: Record<string, string>;
    readonly dependencies?: Record<string, string>;
    readonly devDependencies?: Record<string, string>;
  }
  const packages = new Map(
    ["", "packages/core/", "packages/server/", "packages/cli/", "packages/web/"]
      .map((folder) => `${folder}package.json`)
      .map((path) => [path, JSON.parse(read(path)) as Package] as const),
  );

  test("only React ships with TraceDeck", () => {
    const outside = [...packages.values()].flatMap(({ dependencies = {} }) =>
      Object.entries(dependencies)
        .filter(([, version]) => version !== "workspace:*")
        .map(([name]) => name),
    );
    expect(outside.sort()).toEqual(["react", "react-dom"]);
  });

  test("every version is exact", () => {
    for (const [path, { dependencies, devDependencies }] of packages)
      for (const [name, version] of Object.entries({
        ...dependencies,
        ...devDependencies,
      }))
        expect(version, `${name} in ${path}`).toMatch(
          /^(?:\d+\.\d+\.\d+|workspace:\*)$/,
        );
  });

  test("nothing runs during an install", () => {
    const settings = read("pnpm-workspace.yaml");
    expect(settings).toMatch(/^onlyBuiltDependencies: \[\]$/m);
    expect(settings).toMatch(/^strictDepBuilds: true$/m);
    for (const { scripts = {} } of packages.values())
      expect(Object.keys(scripts).join(" ")).not.toMatch(
        /install|prepare|prepack/,
      );
  });
});

describe("workflows", () => {
  const folder = ".github/workflows";
  const workflows = readdirSync(join(ROOT, folder)).map((name) =>
    read(`${folder}/${name}`),
  );

  test("use only actions pinned to a commit", () => {
    const uses = workflows.flatMap((text) => [
      ...text.matchAll(/uses: *(\S+)/g),
    ]);
    expect(uses.length).toBeGreaterThan(0);
    for (const [, action] of uses) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });

  test("may only read, and never run text from a pull request", () => {
    for (const text of workflows) {
      expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text.match(/permissions:/g)).toHaveLength(1);
      expect(text).not.toMatch(/pull_request_target|github\.event|secrets\./);
      expect(text).toContain("persist-credentials: false");
    }
  });
});
