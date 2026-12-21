import { existsSync, unwatchFile, watchFile } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import {
  openCommand,
  startServer,
  writePrivateFile,
  type LogStore,
} from "@tracedeck/server";
import type { LinkOptions } from "./args.js";
import {
  isInUse,
  linkIn,
  linkPage,
  linkPath,
  removeStaleLinks,
  requestPath,
} from "./linkFile.js";
import type { Environment } from "./run.js";

const CHECK_MS = 250;
const MAX_WAIT_MS = 5000;

/** Opens the private link file, and always tells where it is. The link is never printed. */
async function showLink(
  { open }: LinkOptions,
  port: number,
  link: string,
  env: Environment,
): Promise<void> {
  const isOpened = open && (await env.openBrowser(link));
  env.out(
    `${isOpened ? "If no page opens" : "To sign in"}, open the private link saved in ${link}`,
  );
  env.out(
    `It works once, within 2 minutes. For a new one, run: ${openCommand(port)}`,
  );
}

/** Runs the server until it is told to stop, and returns the exit code. */
export async function serve(
  options: LinkOptions,
  store: LogStore,
  env: Environment,
): Promise<number> {
  const { port: wantedPort } = options;
  const { now, timeZone } = env;
  const folder = join(env.home, ".tracedeck");
  let writing = Promise.resolve();
  /** One change of the link file after the other, or an old link could stay. */
  const next = (change: () => Promise<void>): Promise<void> => {
    const done = writing.then(change);
    writing = done.catch(() => undefined);
    return done;
  };
  const server = await startServer({
    store,
    port: wantedPort,
    now,
    timeZone,
    onLinkGone: () => void next(removeLink).catch(() => undefined),
  });
  const { port } = server.address;
  const link = linkPath(folder, port);
  const request = requestPath(folder, port);
  const removeLink = (): Promise<void> => rm(link, { force: true });
  const saveNewLink = (): Promise<void> => {
    const url = server.newSignInUrl();
    return next(() => writePrivateFile(link, linkPage(url)));
  };
  try {
    await removeStaleLinks(folder, port);
    await rm(request, { force: true });
    watchFile(request, { interval: CHECK_MS }, ({ mtimeMs }) => {
      // Zero means that the file is gone again.
      if (mtimeMs === 0) return;
      rm(request, { force: true })
        .then(saveNewLink)
        .catch(() => undefined);
    });
    if (port !== wantedPort)
      env.out(`Port ${wantedPort} is taken, so TraceDeck uses another one.`);
    env.out(`TraceDeck is running at ${server.origin}`);
    const isSaved = await saveNewLink().then(
      () => true,
      () => false,
    );
    if (!isSaved) {
      env.err(`Could not save the sign-in link in ${link}.\n`);
      return 1;
    }
    await showLink(options, port, link, env);
    env.out("Press Ctrl+C to stop.");
    await env.stopped();
    return 0;
  } finally {
    unwatchFile(request);
    await server.close();
    await next(removeLink).catch(() => undefined);
  }
}

/** Gets a new link from a TraceDeck that already runs, and returns the exit code. */
export async function openAgain(
  options: LinkOptions,
  env: Environment,
): Promise<number> {
  const { port } = options;
  const folder = join(env.home, ".tracedeck");
  const link = linkPath(folder, port);
  const request = requestPath(folder, port);
  if (!(await isInUse(port))) {
    env.err(
      `TraceDeck is not running on port ${port}. Run "tracedeck" to start it.\n`,
    );
    return 1;
  }
  // An old link would look like the answer.
  await rm(link, { force: true });
  await writePrivateFile(request, "");
  for (let waited = 0; !existsSync(link); waited += CHECK_MS) {
    if (waited >= MAX_WAIT_MS) {
      await rm(request, { force: true });
      env.err(
        `TraceDeck did not answer on port ${port}. If it uses another port, add --port <n>.\n`,
      );
      return 1;
    }
    await setTimeout(CHECK_MS);
  }
  if (!options.printLink) {
    await showLink(options, port, link, env);
    return 0;
  }
  const url = linkIn(await readFile(link, "utf8"));
  if (url === null) {
    env.err(`Could not read the link in ${link}.\n`);
    return 1;
  }
  env.out(
    "Anyone who can see this terminal can use this link to sign in, once, within 2 minutes:",
  );
  env.out(url);
  return 0;
}
