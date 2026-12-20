# Security policy

Please do not report vulnerabilities in public issues, pull requests or discussions.

Report them privately through GitHub: open this repository's **Security** tab and choose **Report a vulnerability**. Describe the problem, the steps to reproduce it and its impact. Remove any real prompts, code or tokens from logs you attach.

Until the first release, only the latest commit on `main` is supported.

## What TraceDeck defends against

TraceDeck reads private logs, so it treats these as hostile:

- **Websites in the same browser.** The dashboard listens on `127.0.0.1` only, checks where each request comes from, and needs a random token that changes on every start.
- **Text inside logs.** It is never run, only shown as plain text. Secrets are hidden, and characters that mislead are made visible.
- **Dependencies.** They are pinned and cannot run code during an install. The command line program has none from npm, and it never contacts another computer.
- **Other users of the same computer.** Saved files are private to their owner, and the link that opens the dashboard works once.

TraceDeck never changes Claude Code's files. Redaction is careful, but it cannot recognize every secret, so check exports before you share them. [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) has the details and the remaining risks.
