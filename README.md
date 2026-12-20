# TraceDeck

A local-first, read-only dashboard for your Claude Code sessions: usage, 5-hour windows, weekly pace and session replay.

**Status: in development.** There is no release yet.

## Privacy promise

TraceDeck runs 100% locally, only reads your Claude Code data, and sends nothing anywhere.

Its own settings and cache stay in `~/.tracedeck`. The cache holds totals, times and file paths, but no prompt text or code.

## Try it from source

You need Node 20.19 or newer and pnpm.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js summary
```

| Command    | Shows                                              |
| ---------- | -------------------------------------------------- |
| `summary`  | Totals, weekly pace, limits reached, waste signals |
| `sessions` | One line per session                               |
| `windows`  | Usage in each 5-hour window                        |

Add `--days <n>`, `--project <name>` or `--json` to any command. Set your plan (`pro`, `max`, `ultra` or `api`) in `~/.tracedeck/config.json`.

Reports cover this computer's Claude Code usage only. Dollar values are what the same tokens would cost on the API, not what you pay for a subscription.

## License

[MIT](LICENSE)
