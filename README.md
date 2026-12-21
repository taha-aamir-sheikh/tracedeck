# TraceDeck

A local-first, read-only dashboard for your Claude Code sessions: usage, 5-hour windows, weekly pace and session replay.

**Status: in development.** There is no release yet.

![The Overview page with made-up data](docs/screenshots/overview-1440.png)

## Privacy promise

TraceDeck runs 100% locally, only reads your Claude Code data, and sends nothing anywhere.

Its own settings and cache stay in `~/.tracedeck`. The cache holds totals, times, file paths and, for each secret found, a masked preview with a short fingerprint. It holds no prompt text, code or full secrets. A page can change only two files: `~/.tracedeck/config.json`, which holds your plan and alerts, and `~/.tracedeck/dismissed.json`, which holds a random salt and salted hashes of the secrets you dismissed, never the secrets or any part of them.

The live page is served on `127.0.0.1` only and needs a random token that changes on every start. Anything that looks like a password, key or token in your logs is replaced with `[hidden:<type>]` before it is shown. This catches common formats, not every possible secret. [The threat model](docs/THREAT_MODEL.md) describes the defenses and what remains.

## Try it from source

You need Node 20.19 or newer and pnpm.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js
```

This opens the dashboard in your browser: the current 5-hour window, the value of your usage, running sessions and a searchable list of all sessions. Press `?` on the page for its keyboard shortcuts, and Ctrl+C in the terminal to stop it. Use `--port <n>` to choose the port (default 4317) and `--no-open` to get a private link file instead of a browser window.

Each link signs in one browser, once. For a second browser, start again with `--no-open`: the file then always holds a fresh link. If you moved Claude Code's folder with `CLAUDE_CONFIG_DIR`, TraceDeck reads that one.

Open a session to replay it step by step: prompts, edits as diffs, commands with their output, and errors with the step where the same command worked again. A link such as `/sessions/<id>#step-12` opens one step.

![A replay with made-up data](docs/screenshots/replay-1440.png)

"Hide names" replaces project names, your user name and the folders around your projects, so you can share a screenshot. Paths inside a project and other words stay visible, so check the picture first.

### Plan and limits

Choose your plan there to compare the value of your usage with its price. TraceDeck never reads Claude Code's credentials to guess it. TraceDeck learns your usual 5-hour and weekly limits from the times you reached them, and can warn you before the next one. Anthropic does not publish limits as numbers and they also count Claude on the web and other devices, so these are estimates. The exact usage is in Claude's Settings > Usage.

Ultra limits vary by account ([Claude Monitor](https://claude-monitor.com/claude-ultra-plan-usage-limits), [Let's Data Science](https://letsdatascience.com/news/anthropic-removes-five-hour-claude-limit-for-verified-ultra-56c3c5dc)).

![Plan and limits with made-up data](docs/screenshots/limits-1440.png)

### Secret Shield

It lists the keys, tokens and passwords found in your logs as masked previews, with a link to the replay step where each one appears. TraceDeck never edits or deletes logs, but you can copy a file's path and delete it yourself. Pictures and Claude Code's internal records are not searched.

![Secret Shield with made-up data](docs/screenshots/secrets-1440.png)

### Status line

`tracedeck statusline` prints one line for Claude Code's status line:

```
TraceDeck · window 57% · resets 5:30 pm · ctx 42% · active 45m · ≈$22.96 at API prices
```

These are your 5-hour window, the context of this session, and what the session would cost on the API. Run `node packages/cli/dist/main.js statusline --setup` for the setting to add to Claude Code.

### Export

The Sessions page saves the list you see, or your usage per day, as CSV or JSON. In the terminal:

```sh
node packages/cli/dist/main.js export --format csv --days 30 --hide-names --out sessions.csv
```

Add `--daily` for usage per day. Without `--out`, it prints to the terminal. It never replaces a file that exists.

### Reports in the terminal

| Command    | Shows                                              |
| ---------- | -------------------------------------------------- |
| `summary`  | Totals, weekly pace, limits reached, waste signals |
| `sessions` | One line per session                               |
| `windows`  | Usage in each 5-hour window                        |

Add `--days <n>`, `--project <name>` or `--json` to any of these commands. They use the plan you chose on the Plan and limits page.

Reports cover this computer's Claude Code usage only. Dollar values are what the same tokens would cost on the API, not what you pay for a subscription.

## Tests

`pnpm verify` runs every check. The browser tests need Chromium, which you install once:

```sh
pnpm --filter @tracedeck/web exec playwright install --only-shell chromium
```

`pnpm screenshots` takes the pictures in `docs/screenshots` again, from made-up data.

## License

[MIT](LICENSE). The Geist fonts have their own license, the [SIL Open Font License](packages/web/public/fonts/OFL.txt).
