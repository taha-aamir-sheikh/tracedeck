# TraceDeck

See how you use Claude Code: your 5-hour window, your weekly pace, and a step-by-step replay of every session. It runs on your own computer and only reads Claude Code's logs.

[![CI](https://github.com/taha-aamir-sheikh/tracedeck/actions/workflows/ci.yml/badge.svg)](https://github.com/taha-aamir-sheikh/tracedeck/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/taha-aamir-sheikh/tracedeck/badge)](https://scorecard.dev/viewer/?uri=github.com/taha-aamir-sheikh/tracedeck)

<!-- After the first release: [![npm](https://img.shields.io/npm/v/tracedeck.svg)](https://www.npmjs.com/package/tracedeck) -->

![A 45-second tour of the demo with made-up data: the 5-hour window, a session replay, learned limits, Secret Shield and Hide names](docs/screenshots/demo.gif)

Made for people on a Claude subscription (Pro, Max or Ultra) who want to know how close they are to a limit, and useful with an API key too. You can [try the demo](https://taha-aamir-sheikh.github.io/tracedeck/) first: it runs in your browser on made-up data.

## Quick start

You need Node.js 20.19 or newer.

```sh
npx tracedeck
```

Your browser opens the dashboard. The link it uses works once, so nobody else on your computer can open the page. Press `?` for keyboard shortcuts and Ctrl+C in the terminal to stop.

- `tracedeck open` gives a fresh link for another browser window while TraceDeck runs.
- `--no-open` saves the link in a file only you can read, instead of opening a browser.
- `--port <n>` picks the port (default 4317).
- If you moved Claude Code's folder with `CLAUDE_CONFIG_DIR`, TraceDeck reads that one.

## What you get

**Overview.** How much of your usual 5-hour limit you have used, when the window resets, and whether you are on pace to hit it. Below that: sessions running right now, your week so far, and a few things worth a look, such as a context window that filled up or a command that failed again and again.

**Sessions and replay.** Every session with its active time, prompts, errors and value. Open one to replay it step by step: prompts, edits as diffs, commands with their output, and errors with the step where the same command worked again. A link such as `/sessions/<id>#step-12` opens one step.

![A session replay in the demo](docs/screenshots/demo-replay.png)

**Plan and limits.** Tell TraceDeck your plan once. It learns your usual 5-hour and weekly limits from the times you reached them and can warn you before the next one. It never reads Claude Code's credentials to guess your plan.

**Secret Shield.** Keys, tokens and passwords that ended up in your logs, shown masked, with advice on what to do and a link to the step where each one appeared. Values that look like test keys or examples from documentation are grouped apart, and you can dismiss the rest with a reason.

![Secret Shield in the demo](docs/screenshots/demo-shield.png)

**Status line.** `tracedeck statusline` prints one line for Claude Code's status line:

```
TraceDeck · window 57% · resets 5:30 pm · ctx 42% · active 45m · ≈$22.96 at API prices
```

Run `tracedeck statusline --setup` to see the setting to add to Claude Code. The window part shows when Claude Code sends it, or when the TraceDeck dashboard ran in the last 10 minutes.

**Export and reports.** The Sessions page saves what you see, or your usage per day, as CSV or JSON, with an option to hide names. The same works in the terminal:

```sh
tracedeck export --format csv --days 30 --hide-names --out sessions.csv
```

`tracedeck summary`, `tracedeck sessions` and `tracedeck windows` print reports. Add `--days <n>`, `--project <name>` or `--json`.

**Hide names.** One button (or `h`) hides project names, folders, your user name and session titles, so you can share a screenshot. Prompts and code inside a replay stay visible, and so do paths inside a project. Check the picture before you share it.

## Privacy and security

- **Nothing leaves your computer.** TraceDeck makes no network requests and sends no telemetry. The page is served on `127.0.0.1` only.
- **Read-only.** It reads Claude Code's logs and never changes, moves or deletes anything in `~/.claude`.
- **What it keeps.** Its own files are in `~/.tracedeck`, readable by you only. The cache holds totals, times, file paths and masked previews of secrets, never prompt text, code or whole secrets. Your plan and alerts are in `config.json`; dismissed secrets are in `dismissed.json` as salted hashes, never the secret or any part of it.
- **Who can open the page.** Each start makes a random token. The sign-in link works once and expires after 2 minutes; without it the page shows nothing.
- **Secrets on screen.** Anything that looks like a password, key or token is replaced with `[hidden:<type>]` before it is shown. This catches common formats, not every possible secret.

[The threat model](docs/THREAT_MODEL.md) describes the defenses and what remains. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## How exact are the numbers

- **Tokens** are counted from Claude Code's logs, each reply once. A script that reads the raw logs without TraceDeck's code ([scripts/verify-totals.mjs](scripts/verify-totals.mjs)) checks that the totals match.
- **Dollar values are estimates, not a bill.** They show what the same tokens would cost at Anthropic's public API prices, from a dated price table. On a subscription your price does not change. Replies from a model without a known price say "price unknown".
- **Limits are learned, not official.** Anthropic does not publish limits as numbers, and they also count Claude on the web and your other devices. TraceDeck learns your usual limit from the times you reached it. Ultra limits vary by account ([Claude Monitor](https://claude-monitor.com/claude-ultra-plan-usage-limits), [Let's Data Science](https://letsdatascience.com/news/anthropic-removes-five-hour-claude-limit-for-verified-ultra-56c3c5dc)). Your exact usage is in Claude's Settings > Usage.
- **Active time** leaves out breaks of more than 5 minutes and counts sub-agents that work at the same time once.

## Limits

- **Estimates, not a bill.** Every dollar figure is what the tokens would cost at API prices. It is not what you pay.
- **This PC's Claude Code logs only.** Claude on the web, your phone and other computers are not counted. Two Claude accounts used on one PC are mixed into one set of numbers.
- **Secret Shield finds common formats.** It can miss a secret in an unusual format, and it can show false alarms. Values found only by a name such as `DB_PASSWORD` are listed apart, under "Maybe".

## FAQ

**Does it work without a subscription?** Yes. With an API key, the value becomes an estimated cost, and the 5-hour window does not apply.

**Does it slow Claude Code down?** No. It only reads the log files. The status line command loads nothing but Node's own modules.

**Can I use it on a server or share it on my network?** No. It listens on `127.0.0.1` only, by design.

**Where do the numbers come from if I use Claude on several computers?** Only this computer's Claude Code logs. Usage elsewhere still counts toward your limits, which is one reason the limits are estimates.

**The browser can't open the sign-in file.** Some browsers can't open files in hidden folders such as `~/.tracedeck`, for example Firefox installed as a Snap on Ubuntu. Start TraceDeck, then run `tracedeck open --print-link` in another terminal and paste the link into the browser. Anyone who can see your terminal can use that link, once, within 2 minutes, so the link is never printed unless you ask.

**How do I remove it?** Stop TraceDeck, run `npm uninstall -g tracedeck` if you installed it, remove the `statusLine` setting from `~/.claude/settings.json` if you added it, and delete `~/.tracedeck`. TraceDeck changes nothing else.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to build and test, and the [code of conduct](CODE_OF_CONDUCT.md).

```sh
pnpm install
pnpm --filter @tracedeck/web exec playwright install --only-shell chromium
pnpm verify
```

## License

[MIT](LICENSE). The Geist fonts have their own license, the [SIL Open Font License](packages/web/public/fonts/OFL.txt).
