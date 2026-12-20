# TraceDeck

A local-first, read-only dashboard for your Claude Code sessions: usage, 5-hour windows, weekly pace and session replay.

**Status: in development.** There is no release yet.

![The Overview page with made-up data](docs/screenshots/overview-1440.png)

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

This opens the dashboard in your browser: the current 5-hour window, the value of your usage, running sessions and a searchable list of all sessions. Press `?` on the page for its keyboard shortcuts, and Ctrl+C in the terminal to stop it. Use `--port <n>` to choose the port (default 4317) and `--no-open` to get a private link file instead of a browser window.

Open a session to replay it step by step: prompts, edits as diffs, commands with their output, and errors with the step where the same command worked again. A link such as `/sessions/<id>#step-12` opens one step.

![A replay with made-up data](docs/screenshots/replay-1440.png)

"Hide names" replaces project names, your user name and the folders around your projects, so you can share a screenshot. Paths inside a project and other words stay visible, so check the picture first.

Reports in the terminal:

| Command    | Shows                                              |
| ---------- | -------------------------------------------------- |
| `summary`  | Totals, weekly pace, limits reached, waste signals |
| `sessions` | One line per session                               |
| `windows`  | Usage in each 5-hour window                        |

Add `--days <n>`, `--project <name>` or `--json` to any of these commands. Set your plan (`pro`, `max`, `ultra` or `api`) in `~/.tracedeck/config.json`.

Reports cover this computer's Claude Code usage only. Dollar values are what the same tokens would cost on the API, not what you pay for a subscription.

## Tests

`pnpm verify` runs every check. The browser tests need Chromium, which you install once:

```sh
pnpm --filter @tracedeck/web exec playwright install --only-shell chromium
```

`pnpm screenshots` takes the pictures in `docs/screenshots` again, from made-up data.

## License

[MIT](LICENSE). The Geist fonts have their own license, the [SIL Open Font License](packages/web/public/fonts/OFL.txt).
