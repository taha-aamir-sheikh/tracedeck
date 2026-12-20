import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { findRepoRoot } from "./repo.js";

const root = realpathSync.native(
  mkdtempSync(join(tmpdir(), "tracedeck-repo-")),
);
const repo = join(root, "shop");
mkdirSync(join(repo, ".git"), { recursive: true });
mkdirSync(join(repo, "packages", "api"), { recursive: true });

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("findRepoRoot", () => {
  test("finds the repo from a subfolder, even a deleted one", () => {
    expect(findRepoRoot(join(repo, "packages", "api"))).toBe(repo);
    expect(findRepoRoot(join(repo, "packages", "deleted", "deep"))).toBe(repo);
  });

  test("counts a worktree as its main repo", () => {
    const worktree = join(root, "shop-fix");
    mkdirSync(worktree);
    writeFileSync(
      join(worktree, ".git"),
      `gitdir: ${join(repo, ".git", "worktrees", "fix")}\n`,
    );
    expect(findRepoRoot(worktree)).toBe(repo);
  });

  test("keeps a submodule as its own repo", () => {
    const submodule = join(repo, "vendor");
    mkdirSync(submodule);
    writeFileSync(join(submodule, ".git"), "gitdir: ../.git/modules/vendor\n");
    expect(findRepoRoot(submodule)).toBe(submodule);
  });

  test("never looks up network, relative or broken paths", () => {
    const paths = [
      "\\\\server\\share\\app",
      "//server/share/app",
      "..",
      "",
      "\0",
    ];
    for (const path of paths) expect(findRepoRoot(path)).toBeNull();
  });
});
