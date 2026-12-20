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

| Threat                                      | Defense                                                                                                                                                                                                                                              |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access from the network                     | Listens on `127.0.0.1` only                                                                                                                                                                                                                          |
| DNS rebinding                               | The `Host` header must be exactly `127.0.0.1:<port>` or `localhost:<port>`                                                                                                                                                                           |
| Requests from other websites                | A wrong `Origin` is refused. The session cookie is `HttpOnly` and `SameSite=Strict`                                                                                                                                                                  |
| Requests from pages on other local ports    | The cookie reaches them, because cookies ignore ports. So the server also refuses every request whose `Sec-Fetch-Site` is not this page or the address bar, and no other page may load its answers                                                   |
| Other users of the computer                 | Everything needs a random 256-bit session token, new on every start. The link that opens the browser holds another token that works once. On Linux, where others can see that link in the list of programs, connections from other users are dropped |
| Framing, injected scripts, outside requests | `Content-Security-Policy` allows only TraceDeck's own files, and forbids frames, forms, inline scripts and turning text into HTML                                                                                                                    |
| The token leaking through links or history  | `Referrer-Policy: no-referrer`, and the sign-in link redirects to an address without a token                                                                                                                                                         |
| Path traversal                              | Paths are looked up in a fixed list that is loaded at the start. No request path ever becomes a file path                                                                                                                                            |
| Errors that reveal something                | Errors have fixed texts without stack traces, paths or log text                                                                                                                                                                                      |

### Live updates (`/api/live`)

The same checks as every other request. Events hold redacted text only. A page that stops reading is disconnected before it can fill memory.

### Writing the config (`PUT /api/config`)

The only write that the server accepts. Besides the cookie it needs an `Origin` of this server and a CSRF token in a header, which no form can send. The body is at most 4 KB and must have exactly the known fields. The file is replaced in one step.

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

Only their owner can read them. On Windows the permissions of the user folder protect them. The cache has no prompt text, code or full secrets. It holds totals, file paths, the names of log files, and masked previews with short fingerprints of secrets. A damaged cache counts as empty.

### Dependencies and releases

- The command line program has no runtime dependencies from npm. React is built into the page.
- Versions are pinned, and no dependency may run code while it is installed. New releases are used after 3 days at the earliest, so a hijacked one can be found first.
- GitHub Actions are pinned to commits and have read-only permissions.
- A test fails if shipped code runs text as code, starts a program other than the browser, names an outside address, or uses the network in a new place.
- Before the first release: reserve the package name and scope on npm, publish from GitHub with provenance, require two-factor sign-in, and list the published files.

### Demo build

There is none yet. When one is made, it must contain made-up data only and no server.

## What remains

- **Redaction cannot know every secret.** It misses secrets without a recognizable form: plain words, numbers only, a phrase with spaces, text that is itself encoded (such as base64), or a value that starts with a bracket. Look at an export before you share it.
- **The link is visible for a moment** to other users of the same computer while the browser starts. It works once, and Linux refuses other users, but on other systems a fast attacker could use it first. The user then sees a message that the link was used already. `--no-open` saves the link in a private file instead.
- **Cookies go to every port of `127.0.0.1`.** A hostile program that listens there and that the user opens in the same browser receives the session cookie. Linux refuses it if it runs as another user.
- **Programs that run as the same user** can read the logs and everything in `~/.tracedeck`.

## Tests

Attack tests are next to the code: `attacks`, `files`, `load`, `peer` and `sourceRules` in `packages/server/src`, `hostile` in `packages/cli/src` and `packages/web/src/testing`, and `redactBypass` and `unicode` in `packages/core/src`. The `fuzz` tests try random input. `FUZZ_RUNS=20000 pnpm test fuzz` searches longer.
