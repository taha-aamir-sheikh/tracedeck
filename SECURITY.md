# Security policy

## Supported versions

| Version | Supported |
| ------- | --------- |
| 0.1.x   | Yes       |
| < 0.1   | No        |

Security fixes go to the latest 0.1.x release on npm and to `main`. Versions published by the Release workflow carry an npm provenance statement that links them to the commit and workflow run they came from.

## Reporting a vulnerability

Please do not report vulnerabilities in public issues, pull requests or discussions.

Report them privately through GitHub's private vulnerability reporting: [open a report](https://github.com/taha-aamir-sheikh/tracedeck/security/advisories/new), or open this repository's **Security** tab and choose **Report a vulnerability**.

Include:

- the TraceDeck version (`npx tracedeck --version`), your operating system and Node.js version
- what the problem is and what an attacker could do with it
- the steps to reproduce it, or a small proof of concept
- any fix you suggest

Remove any real prompts, code or tokens from logs you attach.

## What happens next

- We acknowledge your report within 7 days.
- We confirm or reject the problem, and tell you why, within 14 days of the report.
- We aim to release a fix within 90 days, and keep you updated until then.

## Disclosure policy

We follow coordinated disclosure. Please keep the problem private until a fixed version is released, or until 90 days have passed, whichever comes first. When the fix is out we publish a GitHub security advisory that describes the problem, the affected and fixed versions, and credits you unless you ask us not to.

## What TraceDeck defends against

TraceDeck reads private logs, so it treats these as hostile:

- **Websites in the same browser.** The dashboard listens on `127.0.0.1` only, checks where each request comes from, and needs a random token that changes on every start.
- **Text inside logs.** It is never run, only shown as plain text. Secrets are hidden, and characters that mislead are made visible.
- **Dependencies.** They are pinned and cannot run code during an install. The command line program has none from npm, and it never contacts another computer.
- **Other users of the same computer.** Saved files are private to their owner, also on Windows. The link that opens the dashboard is kept in such a file, works once, and expires after 2 minutes. Dismissed secrets are kept as salted hashes only.

TraceDeck never changes Claude Code's files. Redaction is careful, but it cannot recognize every secret, so check exports before you share them. [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) has the details and the remaining risks.
