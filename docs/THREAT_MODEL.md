# Threat model

This says what TraceDeck protects, from whom, and how. It is for people who review or change the code. To report a problem, see [SECURITY.md](../SECURITY.md).

## What TraceDeck is

A program that a developer runs on their own computer. It reads Claude Code's logs, prints reports, and serves a dashboard to the browser on the same computer. It has no accounts, no cloud part and no telemetry.

## What we protect

1. **The logs.** They hold prompts, source code and command output, often from private work.
2. **Secrets inside the logs**, such as API keys and passwords that a command printed.
3. **The computer.** Reading a log must never run code, write outside `~/.tracedeck` or contact another computer.
4. **The user's trust.** What the page or terminal shows must be what is in the log, without tricks that mislead.

## Who could attack

| Attacker                            | What they can do                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A website open in the same browser  | Send requests to `127.0.0.1`, point its own name at `127.0.0.1` (DNS rebinding), open TraceDeck in a frame or new tab                  |
| Someone whose text ends up in a log | Put any text in a web page, file, package or issue that Claude Code reads: HTML, terminal codes, huge or broken rows, misleading names |
| A hostile npm package               | Run code while TraceDeck is built or installed, or inside it                                                                           |
| Another user of the same computer   | Connect to `127.0.0.1`, list running programs, read files that are open to everyone                                                    |
| Someone who imitates TraceDeck      | Publish a package with the same or a similar name                                                                                      |

## Out of scope

- Programs that already run as the same user, and administrators. They can read the logs without TraceDeck.
- A browser, browser extension, Node.js or operating system that is itself hostile.
- Deleting or cleaning logs. TraceDeck never changes them.

## Entry points and defenses

### HTTP server (`packages/server`)

| Threat                                      | Defense                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access from the network                     | Listens on `127.0.0.1` only                                                                                                                                                                                                                                                                                                                                                   |
| DNS rebinding                               | The `Host` header must be exactly `127.0.0.1:<port>` or `localhost:<port>`                                                                                                                                                                                                                                                                                                    |
| Requests from other websites                | A wrong `Origin` is refused. The session cookie is `HttpOnly` and `SameSite=Strict`                                                                                                                                                                                                                                                                                           |
| Requests from pages on other local ports    | The cookie reaches them, because cookies ignore ports. So the server also refuses every request whose `Sec-Fetch-Site` is not this page or the address bar, and no other page may load its answers                                                                                                                                                                            |
| Other users of the computer                 | Everything needs a random 256-bit session token, new on every start. The link that opens the browser holds another token that works once, for 2 minutes. It is saved in a file only the owner can read and is never in a program's arguments; `tracedeck open --print-link` shows it in the terminal only when asked. On Linux, connections from other users are also dropped |
| Framing, injected scripts, outside requests | `Content-Security-Policy` allows only TraceDeck's own files, and forbids frames, forms, inline scripts and turning text into HTML                                                                                                                                                                                                                                             |
| The token leaking through links or history  | `Referrer-Policy: no-referrer`, and the sign-in link redirects to an address without a token                                                                                                                                                                                                                                                                                  |
| Path traversal                              | Paths are looked up in a fixed list that is loaded at the start. No request path ever becomes a file path                                                                                                                                                                                                                                                                     |
| Errors that reveal something                | Errors have fixed texts without stack traces, paths or log text                                                                                                                                                                                                                                                                                                               |

### Live updates (`/api/live`)

The same checks as every other request. Events hold redacted text only. A page that stops reading is disconnected before it can fill memory.

### Writes (`PUT /api/config`, `PUT /api/dismissals`)

The only two writes that the server accepts: the plan and alerts, and dismissed secrets. Besides the cookie they need an `Origin` of this server and a CSRF token in a header, which no form can send. A body is at most 4 KB and must have exactly the known fields. Files are replaced in one step. Neither touches Claude Code's logs.

A dismissed secret is stored as a SHA-256 hash of the secret with a random salt that never leaves `~/.tracedeck/dismissed.json`, plus the reason and the date. The file holds no secret and no part of one, such as its first characters.

### Reading files

- Only `*.jsonl` files inside Claude Code's `projects` folder are read, also when `CLAUDE_CONFIG_DIR` moved it. Links inside it are not followed.
- The folder names in logs are used for one thing: to find the git repository they belong to. Network paths are skipped, because opening one would contact a server. A `.git` that is not a small, normal file is not read.
- Files may be broken, huge, replaced or deleted at any time. Rows over a size limit or with extreme nesting are skipped and counted, and files are read in pieces. One bad row never hides the rest of a session.

### Text from logs

- Text, names and paths go through `redact()`, which replaces secrets with `[hidden:<type>]`. It also finds secrets that are split over lines, link-encoded, escaped, or broken up by colours and invisible characters. The server checks every answer a second time before sending it. The scanner gives out masked previews only.
- The page shows text as plain text. React escapes it, a lint rule forbids raw HTML, and links never use addresses from logs.
- Characters that hide or reverse text are shown as their code, such as `[U+202E]`. File paths and project names in which letters of another alphabet imitate Latin ones are marked on the page.

### Terminal output, status line and exports

- Control characters and invisible characters are removed from terminal output, so a log cannot move the cursor, change the title or add hidden links.
- The status line prints numbers and times only, never text from its input or from logs.
- Cells in CSV exports that a spreadsheet would run as a formula are made harmless. `--out` creates new files only, never in Claude Code's folder.
- An unexpected error prints its kind only, because its message could quote a log.

### Files in `~/.tracedeck`

Only their owner can read them: mode 0600 (folders 0700) on macOS and Linux, and on Windows an access list on the files and the folder that drops other rights and allows the owner only. The folder is narrowed again on every start, in case something widened it. Tests check this on all three systems. The cache has no prompt text, code or full secrets. It holds totals, file paths, the names of log files, and masked previews with short fingerprints of secrets. A damaged cache counts as empty.

The sign-in link is saved in such a file too, never printed, logged or passed to the browser on its command line. The file is deleted as soon as the link is used, when TraceDeck stops, or after 2 minutes if nobody used it. `tracedeck open` asks the running server for a new one.

### Dependencies and releases

- The command line program has no runtime dependencies from npm. React is built into the page.
- Versions are pinned, and no dependency may run code while it is installed. New releases are used after 3 days at the earliest, so a hijacked one can be found first.
- GitHub Actions are pinned to commits and read-only. Three jobs get one more right each, and a test allows exactly these: publishing to npm (an OIDC token), putting the demo on the `gh-pages` branch, and uploading Scorecard results.
- A test fails if shipped code runs text as code, starts a program other than the browser and Windows' `icacls` (which sets file permissions), names an outside address, or uses the network in a new place.
- npm gets one package, `tracedeck`, with a list of files and no install scripts. It is published only by the Release workflow through npm trusted publishing, with provenance and without a stored token ([RELEASING.md](RELEASING.md)). CI installs the packed file on all three systems, starts it, and scans it for secrets.

### Demo build

`pnpm demo:build` makes a static site from made-up logs: the real server's answers are recorded while it builds, so the site has no server and nothing to send. It carries the same Content-Security-Policy as the app, and a browser test fails if it requests anything but its own files.

## What remains

- **Redaction cannot know every secret.** It misses secrets without a recognizable form: plain words, numbers only, a phrase with spaces, text that is itself encoded (such as base64), or a value that starts with a bracket. Look at an export before you share it.
- **A program of the same user could take the link first** from its private file. It works once, so the user then sees that it was used already and can run `tracedeck open` for a new one.
- **Cookies go to every port of `127.0.0.1`.** A hostile program that listens there and that the user opens in the same browser receives the session cookie. Linux refuses it if it runs as another user.
- **Programs that run as the same user** can read the logs and everything in `~/.tracedeck`.

## Tests

Attack tests are next to the code: `attacks`, `files`, `load`, `peer` and `sourceRules` in `packages/server/src`, `hostile` in `packages/cli/src` and `packages/web/src/testing`, and `redactBypass` and `unicode` in `packages/core/src`. The `fuzz` tests try random input. `FUZZ_RUNS=20000 pnpm test fuzz` searches longer.
