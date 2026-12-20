import { readdir, rm } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";

/** Where the sign-in link of the server on this port is saved. */
export const linkPath = (folder: string, port: number): string =>
  join(folder, `link-${port}.txt`);

const isInUse = (port: number): Promise<boolean> =>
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
      const port = Number(/^link-(\d{1,5})\.txt$/.exec(name)?.[1] ?? NaN);
      if (Number.isNaN(port) || port > 65_535) return;
      if (port === ownPort || !(await isInUse(port)))
        await rm(join(folder, name), { force: true });
    }),
  );
}
