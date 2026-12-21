# Changelog

All notable changes to TraceDeck. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

The first release.

### Added

- `npx tracedeck` opens a local, read-only dashboard for Claude Code sessions, on `127.0.0.1` only, with a sign-in link that works once.
- Overview: share of your usual 5-hour limit, reset time, pace, running sessions, the week so far, things worth a look, and projects with when each was last active.
- Sessions with active time (breaks over 5 minutes and parallel sub-agents counted once), and a step-by-step replay with diffs, command output and a timeline.
- Plan and limits: choose your plan once; usual 5-hour and weekly limits learned from your logs, with alerts.
- Secret Shield: masked secrets found in logs, advice per type, dismissals stored as salted hashes. Only strong signals count as needing attention; values found only by a name such as `DB_PASSWORD`, test values and documentation keys are grouped apart.
- Hide names for screenshots and exports.
- CSV and JSON export, terminal reports (`summary`, `sessions`, `windows`), a Claude Code status line, and `tracedeck open` for a fresh link.
- Dollar values are labeled as estimates at API prices, never as a bill.

[0.1.0]: https://github.com/taha-aamir-sheikh/tracedeck/releases/tag/v0.1.0
