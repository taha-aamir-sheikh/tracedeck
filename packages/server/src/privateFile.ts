import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

const MAX_WAIT_MS = 1000;

/**
 * Windows refuses to replace a file for the moment that another program has it open. The
 * waits grow, so they cannot stay in step with a program that reads it again and again.
 */
async function replace(from: string, to: string, waitMs = 10): Promise<void> {
  try {
    await rename(from, to);
  } catch (error) {
    const { code = "" } = error as NodeJS.ErrnoException;
    if (waitMs > MAX_WAIT_MS || !["EPERM", "EACCES", "EBUSY"].includes(code))
      throw error;
    await setTimeout(waitMs);
    await replace(from, to, waitMs * 2);
  }
}

/**
 * Windows ignores file modes, and other programs may have widened the folders a file takes
 * its permissions from. So the file drops those and gets one rule: its owner only.
 */
const ownerOnlyOnWindows = (path: string): Promise<unknown> =>
  process.platform === "win32"
    ? run(
        join(
          process.env["SystemRoot"] ?? "C:\\Windows",
          "System32",
          "icacls.exe",
        ),
        [
          path,
          "/inheritance:r",
          "/grant:r",
          `${process.env["USERDOMAIN"] ?? "."}\\${userInfo().username}:F`,
        ],
      )
    : Promise.resolve();

/** Replaces a file in one step, readable and writable by its owner only. */
export async function writePrivateFile(
  path: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    // Empty until only its owner can read it, as the content can be a sign-in link.
    await writeFile(temporary, "", { mode: 0o600, flag: "wx" });
    await ownerOnlyOnWindows(temporary);
    await writeFile(temporary, content);
    await replace(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
