import { readFileSync } from "node:fs";
import type { Socket } from "node:net";

/** Finds the owner of the socket at the other end in the text of /proc/net/tcp or tcp6. */
export function ownerIn(
  table: string,
  clientPort: number,
  serverPort: number,
): number | null {
  const hex = (port: number): string =>
    port.toString(16).toUpperCase().padStart(4, "0");
  for (const line of table.split("\n")) {
    const [, local, remote, , , , , uid] = line.trim().split(/\s+/);
    if (
      local?.endsWith(`:${hex(clientPort)}`) &&
      remote?.endsWith(`:${hex(serverPort)}`)
    )
      return Number(uid);
  }
  return null;
}

/**
 * Whether a connection comes from this user. Only Linux tells. Other users cannot read the link
 * file, so this is a second wall in case a link leaks.
 */
export function isSameUser({ remotePort, localPort }: Socket): boolean {
  const own = process.getuid?.();
  if (process.platform !== "linux" || own === undefined) return true;
  if (remotePort === undefined || localPort === undefined) return false;
  let tables: string[];
  try {
    tables = ["tcp", "tcp6"].map((name) =>
      readFileSync(`/proc/self/net/${name}`, "utf8"),
    );
  } catch {
    // Some systems hide or lack these files.
    return true;
  }
  const owner = ownerIn(tables.join("\n"), remotePort, localPort);
  return owner === own;
}
