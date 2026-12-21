# Contributing to TraceDeck

Thank you for helping. Bug reports, ideas and pull requests are all welcome. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

Security problems go to the private channel in [SECURITY.md](SECURITY.md), never to a public issue.

## Set up

You need Node.js 20.19 or newer and pnpm.

```sh
pnpm install
pnpm --filter @tracedeck/web exec playwright install --only-shell chromium
pnpm verify
```

`pnpm verify` builds everything, lints, runs every test (including the browser tests) and audits the dependencies. It must pass before a pull request is merged, on Windows, macOS and Linux.

Speed tests allow 5 times their budget, because shared and busy machines run slow. `PERF=1 pnpm test --no-file-parallelism` checks the strict budgets; CI runs it in the `perf` job, which reports and does not block a merge.

To run your build against your own logs: `pnpm build`, then `node packages/cli/dist/main.js`.

## How the code is laid out

| Folder            | What it does                                                          |
| ----------------- | --------------------------------------------------------------------- |
| `packages/core`   | Pure functions: reading log rows, sessions, limits, prices, redaction |
| `packages/server` | Reads the logs, keeps a cache, serves the page on `127.0.0.1`         |
| `packages/web`    | The dashboard (React), built into the server's files                  |
| `packages/cli`    | The `tracedeck` command, published to npm as one package              |
| `scripts`         | Packing, smoke tests and the token check against raw logs             |

## Rules that keep TraceDeck safe

- Never write, move or delete anything under `~/.claude`.
- No network requests and no telemetry from `core`, `server` or `cli`.
- Treat log text as hostile: never run it, show it as plain text, and pass anything shown or exported through `redact()`.
- Files that TraceDeck writes are readable by their owner only.
- No new runtime dependencies. Development dependencies must be pinned and justified.

A test in `packages/server/src/sourceRules.test.ts` checks several of these.

## Code and tests

- Strict TypeScript, no `any`. Keep functions in `core` pure.
- Small files with clear names, and no dead code.
- Every change comes with Vitest tests. Cover broken input, empty files and very large files.
- Test data is small and made up. Never use real prompts, code, names or keys, not even in screenshots. `pnpm screenshots` takes the pictures from made-up data.

## Pull requests

- Keep each pull request to one topic, with small commits and clear messages.
- Say what changed and how you tested it. The template lists the checks.
- Changes the user can see belong in `CHANGELOG.md`.
