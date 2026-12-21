import { readFileSync } from "node:fs";

/** The one place that holds the version. The page gets it from the same file. */
export const { version: VERSION } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { readonly version: string };
