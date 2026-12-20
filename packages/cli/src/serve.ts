import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  startServer,
  writePrivateFile,
  type LogStore,
} from "@tracedeck/server";
import type { ServeOptions } from "./args.js";
import { linkPath, removeStaleLinks } from "./linkFile.js";
import type { Environment } from "./run.js";

/** Runs the server until it is told to stop. The token is never printed. */
export async function serve(
  { port, open }: ServeOptions,
  store: LogStore,
  env: Environment,
): Promise<void> {
  const { now, timeZone } = env;
  let usesFile = false;
  let saving = Promise.resolve();
  const saveLink = (url: string): Promise<void> =>
    writePrivateFile(link, `${url}\n`);
  const server = await startServer({
    store,
    port,
    now,
    timeZone,
    onNewLink: (url) => {
      if (usesFile) saving = saveLink(url).catch(() => undefined);
    },
  });
  const folder = join(env.home, ".tracedeck");
  const link = linkPath(folder, server.address.port);
  try {
    await removeStaleLinks(folder, server.address.port);
    if (server.address.port !== port)
      env.out(`Port ${port} is taken, so TraceDeck uses another one.`);
    env.out(`TraceDeck is running at ${server.origin}`);
    if (!open || !(await env.openBrowser(server.signInUrl))) {
      usesFile = true;
      await saveLink(server.signInUrl);
      env.out(`To sign in, open the private link saved in ${link}`);
    }
    env.out("Press Ctrl+C to stop.");
    await env.stopped();
  } finally {
    usesFile = false;
    await saving;
    await rm(link, { force: true });
    await server.close();
  }
}
