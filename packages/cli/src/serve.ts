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
  const server = await startServer({ store, port, now, timeZone });
  const folder = join(env.home, ".tracedeck");
  const link = linkPath(folder, server.address.port);
  try {
    await removeStaleLinks(folder, server.address.port);
    if (server.address.port !== port)
      env.out(`Port ${port} is taken, so TraceDeck uses another one.`);
    env.out(`TraceDeck is running at ${server.origin}`);
    if (!open || !(await env.openBrowser(server.signInUrl))) {
      await writePrivateFile(link, `${server.signInUrl}\n`);
      env.out(`To sign in, open the private link saved in ${link}`);
    }
    env.out("Press Ctrl+C to stop.");
    await env.stopped();
  } finally {
    await rm(link, { force: true });
    await server.close();
  }
}
