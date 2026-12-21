// The static demo: the real app on made-up logs, with every API answer recorded at build time
// from the real server, so it needs no server and makes no request outside its own files.
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LogStore, startServer } from "@tracedeck/server";
import { defineConfig, mergeConfig } from "vite";
import { DEMO_NOW, writeDemo } from "./src/testing/demo.ts";
import base from "./vite.config.js";

const OUT = join(import.meta.dirname, "../../demo-dist");
const RANGES = ["today", "7", "30"];
// The server's policy, as a page on GitHub Pages cannot send headers. Meta tags ignore frame-ancestors.
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'";

/** The same key the demo looks up: path and query, without a search. */
const keyOf = (path) => {
  const url = new URL(path, "http://demo");
  url.searchParams.delete("q");
  return url.pathname + url.search;
};

const query = (params) =>
  new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== null),
  ).toString();

/** The first list of running sessions that the live connection sends. */
async function firstRunning(response) {
  const reader = response.body.getReader();
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error("The live connection ended");
    text += new TextDecoder().decode(value);
    const data = /event: running\ndata: (.*)\n\n/.exec(text)?.[1];
    if (data === undefined) continue;
    await reader.cancel();
    return JSON.parse(data);
  }
}

async function record() {
  const home = await mkdtemp(join(tmpdir(), "tracedeck-demo-"));
  const server = await writeDemo(home)
    .then(() =>
      LogStore.open({
        home,
        onProgress: () => undefined,
        warn: () => undefined,
      }),
    )
    .then((store) =>
      startServer({ store, port: 0, now: () => DEMO_NOW, timeZone: "UTC" }),
    );
  try {
    const signIn = await fetch(server.newSignInUrl(), { redirect: "manual" });
    const cookie = signIn.headers.get("set-cookie")?.split(";")[0] ?? "";
    const get = async (path) => {
      const response = await fetch(server.origin + path, {
        headers: { cookie },
      });
      if (!response.ok) throw new Error(`${path} gave ${response.status}`);
      return response;
    };
    const data = {};
    const keep = async (path) => {
      data[keyOf(path)] = await (await get(path)).json();
      return data[keyOf(path)];
    };

    const projects = await keep("/api/projects?days=3650");
    await keep("/api/limits?days=14");
    await keep("/api/config");
    await keep("/api/secrets");
    for (const project of [null, ...projects.map((one) => one.project)]) {
      if (project !== null) await keep(`/api/secrets?${query({ project })}`);
      for (const days of RANGES)
        for (const name of ["summary", "sessions", "daily"])
          await keep(`/api/${name}?${query({ days, project })}`);
    }
    data.live = await firstRunning(await get("/api/live"));

    await mkdir(join(OUT, "demo", "sessions"), { recursive: true });
    const { sessions } = await (await get("/api/sessions?days=3650")).json();
    for (const { id } of sessions) {
      if (!/^[\w-]+$/.test(id)) throw new Error(`Unusual session id ${id}`);
      const replay = await (await get(`/api/sessions/${id}`)).text();
      await writeFile(join(OUT, "demo", "sessions", `${id}.json`), replay);
    }
    await writeFile(join(OUT, "demo", "data.json"), JSON.stringify(data));
    // GitHub Pages answers unknown paths with this page, so links into the demo work.
    await copyFile(join(OUT, "index.html"), join(OUT, "404.html"));
  } finally {
    await server.close();
    await rm(home, { recursive: true, force: true });
  }
}

export default mergeConfig(
  base,
  defineConfig({
    base: process.env["DEMO_BASE"] ?? "/tracedeck/",
    define: { "import.meta.env.DEMO": "true" },
    build: { outDir: OUT, emptyOutDir: true },
    plugins: [
      {
        name: "tracedeck-demo",
        apply: "build",
        transformIndexHtml: (html) =>
          html.replace(
            "<head>",
            `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
          ),
        closeBundle: record,
      },
    ],
  }),
);
