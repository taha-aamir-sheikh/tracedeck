import { readdir, rm } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";

/** Where the sign-in link of the server on this port is saved while it works. */
export const linkPath = (folder: string, port: number): string =>
  join(folder, `link-${port}.html`);

/**
 * `tracedeck open` creates this file to ask the server on this port for a new link. Only
 * the owner can write in the folder, so nobody else can ask.
 */
export const requestPath = (folder: string, port: number): string =>
  join(folder, `open-${port}.request`);

/** A page that goes on to the link, so the link itself is in no program's arguments. */
export const linkPage = (url: string): string =>
  `<!doctype html>
<meta charset="utf-8">
<title>TraceDeck</title>
<meta http-equiv="refresh" content="0;url=${url}">
<p><a href="${url}">Open TraceDeck</a></p>
`;

/** The link inside a page from `linkPage`. */
export const linkIn = (page: string): string | null =>
  /url=(http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+)"/.exec(page)?.[1] ?? null;

export const isInUse = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const finish = (inUse: boolean): void => {
      socket.destroy();
      resolve(inUse);
    };
    socket.once("connect", () => {
      finish(true);
    });
    socket.once("error", () => {
      finish(false);
    });
  });

/**
 * Deletes links left behind by servers that were killed. `ownPort` was free until now, so
 * its link is old. Any other link stays while its port is in use by another TraceDeck.
 */
export async function removeStaleLinks(
  folder: string,
  ownPort: number,
): Promise<void> {
  const names = await readdir(folder).catch(() => []);
  await Promise.all(
    names.map(async (name) => {
      const port = Number(/^link-(\d{1,5})\.html$/.exec(name)?.[1] ?? NaN);
      if (Number.isNaN(port) || port > 65_535) return;
      if (port === ownPort || !(await isInUse(port)))
        await rm(join(folder, name), { force: true });
    }),
  );
}
