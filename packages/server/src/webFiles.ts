import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The built page. The same path works from `src` and from `dist`. */
const WEB_FOLDER = fileURLToPath(new URL("../dist/web", import.meta.url));

const TYPES: ReadonlyMap<string, string> = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);

export interface WebFile {
  readonly type: string;
  readonly body: Buffer;
}

/**
 * Loads the page's files by URL path. Requests are only ever looked up in this map, never
 * turned into a file path, so no request can reach any other file.
 */
export function loadWebFiles(): ReadonlyMap<string, WebFile> {
  const files = new Map<string, WebFile>();
  for (const name of readdirSync(WEB_FOLDER, {
    recursive: true,
    encoding: "utf8",
  })) {
    const path = join(WEB_FOLDER, name);
    const type = TYPES.get(extname(name));
    if (!type || !statSync(path).isFile()) continue;
    files.set(`/${name.split(sep).join("/")}`, {
      type,
      body: readFileSync(path),
    });
  }
  const index = files.get("/index.html");
  if (index) files.set("/", index);
  return files;
}
