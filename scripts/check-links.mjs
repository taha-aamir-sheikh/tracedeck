#!/usr/bin/env node
// Checks every link in the Markdown files: relative links must point to a file in the repository.
// With --external it also opens every outside link, which CI does; local runs stay offline.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const external = process.argv.includes("--external");
// Pages that exist only after the first release or once GitHub Pages is on (docs/RELEASING.md).
const AFTER_LAUNCH = [
  "https://taha-aamir-sheikh.github.io/tracedeck/",
  "https://api.scorecard.dev/projects/github.com/taha-aamir-sheikh/tracedeck/badge",
  "https://scorecard.dev/viewer/?uri=github.com/taha-aamir-sheikh/tracedeck",
  "https://github.com/taha-aamir-sheikh/tracedeck/releases/tag/v0.1.0",
];

const markdown = readdirSync(root, { recursive: true })
  .filter((name) => name.endsWith(".md"))
  .filter((name) => !/node_modules|^\.|[\\/]\.|dist/.test(name));

const linksIn = (text) => {
  const visible = text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/```[\s\S]*?```/g, "");
  return [
    ...visible.matchAll(/\]\(([^)\s]+)\)/g),
    ...visible.matchAll(/^\[[^\]]+\]:\s*(\S+)/gm),
    ...visible.matchAll(/<(https?:\/\/[^>]+)>/g),
  ].map(([, link]) => link);
};

async function reachable(url) {
  for (const method of ["HEAD", "GET"]) {
    const response = await fetch(url, {
      method,
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": "tracedeck-link-check" },
    }).catch(() => null);
    if (response?.ok) return "ok";
    // Some sites refuse scripts. They answer, so the link is not broken.
    if (response && [401, 403, 429].includes(response.status)) return "refused";
  }
  return "broken";
}

const problems = [];
const outside = new Map();
for (const file of markdown) {
  for (const link of linksIn(readFileSync(join(root, file), "utf8"))) {
    if (/^https?:\/\//.test(link)) {
      if (!AFTER_LAUNCH.includes(link)) outside.set(link, file);
      continue;
    }
    if (/^(mailto:|#)/.test(link)) continue;
    const target = join(
      root,
      dirname(file),
      decodeURIComponent(link.split("#")[0]),
    );
    if (!existsSync(target))
      problems.push(`${file}: ${link} (no ${relative(root, target)})`);
  }
}
if (external)
  for (const [url, file] of outside) {
    const result = await reachable(url);
    if (result === "broken") problems.push(`${file}: ${url}`);
    else console.log(`${result} ${url}`);
  }

if (problems.length > 0) {
  console.error(`Broken links:\n${problems.join("\n")}`);
  process.exitCode = 1;
} else {
  console.log(
    `${markdown.length} files checked${external ? `, ${outside.size} outside links opened` : ""}.`,
  );
}
