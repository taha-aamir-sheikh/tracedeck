# TraceDeck

A local-first, read-only dashboard for your Claude Code sessions: usage, 5-hour windows, weekly pace and session replay.

**Status: in development.** There is no release yet.

## Privacy promise

TraceDeck runs 100% locally, only reads your Claude Code data, and sends nothing anywhere.

Its own settings and cache stay in `~/.tracedeck`. The cache holds totals, times and file paths, but no prompt text or code.

The live page is served on `127.0.0.1` only and needs a random token that changes on every start. Anything that looks like a password, key or token in your logs is replaced with `[hidden:<type>]` before it is shown. This catches common formats, not every possible secret.

## Try it from source

You need Node 20.19 or newer and pnpm.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js
```

This opens a live page in your browser. Press Ctrl+C to stop it. Use `--port <n>` to choose the port (default 4317) and `--no-open` to get a private link file instead of a browser window.

Reports in the terminal:

| Command    | Shows                                              |
| ---------- | -------------------------------------------------- |
| `summary`  | Totals, weekly pace, limits reached, waste signals |
| `sessions` | One line per session                               |
| `windows`  | Usage in each 5-hour window                        |

Add `--days <n>`, `--project <name>` or `--json` to any of these commands. Set your plan (`pro`, `max`, `ultra` or `api`) in `~/.tracedeck/config.json`.

Reports cover this computer's Claude Code usage only. Dollar values are what the same tokens would cost on the API, not what you pay for a subscription.

## License

[MIT](LICENSE)
