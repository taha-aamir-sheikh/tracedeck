import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";

/** Windows refuses to replace a file for the moment that another program has it open. */
async function replace(from: string, to: string, tries = 5): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    const { code = "" } = error as NodeJS.ErrnoException;
    if (tries === 1 || !["EPERM", "EACCES", "EBUSY"].includes(code))
      throw error;
    await setTimeout(50);
    await replace(from, to, tries - 1);
  }
}

/**
 * Replaces a file in one step, readable and writable by its owner only. Windows ignores
 * these modes, so there the file is protected by the user folder's permissions.
 */
export async function writePrivateFile(
  path: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { mode: 0o600, flag: "wx" });
    await replace(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
