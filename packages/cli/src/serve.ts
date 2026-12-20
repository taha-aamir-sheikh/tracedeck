import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  startServer,
  writePrivateFile,
  type LogStore,
} from "@tracedeck/server";
import type { ServeOptions } from "./args.js";
import type { Environment } from "./run.js";

/** Runs the server until it is told to stop. The token is never printed. */
export async function serve(
  { port, open }: ServeOptions,
  store: LogStore,
  env: Environment,
): Promise<void> {
  const { now, timeZone } = env;
  const server = await startServer({ store, port, now, timeZone });
  const linkPath = join(
    env.home,
    ".tracedeck",
    `link-${server.address.port}.txt`,
  );
  try {
    if (server.address.port !== port)
      env.out(`Port ${port} is taken, so TraceDeck uses another one.`);
    env.out(`TraceDeck is running at ${server.origin}`);
    if (!open || !(await env.openBrowser(server.signInUrl))) {
      await writePrivateFile(linkPath, `${server.signInUrl}\n`);
      env.out(`To sign in, open the private link saved in ${linkPath}`);
    }
    env.out("Press Ctrl+C to stop.");
    await env.stopped();
  } finally {
    await rm(linkPath, { force: true });
    await server.close();
  }
}
