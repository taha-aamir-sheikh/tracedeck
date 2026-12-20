import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

/**
 * Opening \\server\share, or /net/server on some systems, would contact that server. The
 * last character of Unicode in a path crashes some Node versions on Windows.
 */
const isSafe = (path: string): boolean =>
  isAbsolute(path) &&
  !/^(?:[\\/]{2}|\/(?:net|Network)\/)|\u{10FFFF}/u.test(path);
/** A worktree's file holds one path. */
const MAX_GIT_FILE_BYTES = 10_000;

/** A worktree's `.git` is a file that points into the main repo, so both count as one project. */
function mainRepo(root: string): string {
  const git = join(root, ".git");
  const found = statSync(git);
  // Anything but a small, normal file could keep the program waiting.
  if (!found.isFile() || found.size > MAX_GIT_FILE_BYTES) return root;
  const main = /^gitdir: (.+)[\\/]\.git[\\/]worktrees[\\/]/m.exec(
    readFileSync(git, "utf8"),
  )?.[1];
  return main && isSafe(main) ? main : root;
}

/** Finds the git repo that holds a logged folder. The folder itself may be gone by now. */
export function findRepoRoot(cwd: string): string | null {
  if (!isSafe(cwd)) return null;
  try {
    for (let folder = cwd; ; folder = dirname(folder)) {
      if (existsSync(join(folder, ".git"))) {
        const root = mainRepo(folder);
        return existsSync(root) ? realpathSync.native(root) : root;
      }
      if (dirname(folder) === folder) return null;
    }
  } catch {
    return null;
  }
}

/** Asks for each folder's repo once, because thousands of rows share a few folders. */
export function cachedRepoRoot(): (cwd: string) => string | null {
  const roots = new Map<string, string | null>();
  return (cwd) => {
    const known = roots.get(cwd);
    if (known !== undefined) return known;
    const root = findRepoRoot(cwd);
    roots.set(cwd, root);
    return root;
  };
}
