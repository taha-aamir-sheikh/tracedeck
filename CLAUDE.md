# TraceDeck

These rules apply to every session that works on this repository.

## Product

TraceDeck is an open-source, local-first, read-only dashboard for Claude Code sessions. It shows usage, 5-hour windows, weekly pace and session replay. It is built for subscription users first (Pro, Max, Ultra) and API users second. Users install it with `npx tracedeck`.

## Security (non-negotiable)

- Never write, move or delete anything under `~/.claude`.
- Make zero network calls and send zero telemetry from `core` and `cli`.
- Treat all log content as untrusted. Never evaluate or execute it, escape it when displaying it, and strip control characters from terminal output.
- All log text shown or exported must pass through redact().
- Handle paths safely. Path traversal must not be possible.
- Create config files readable and writable by their owner only (mode 0600).
- Any future local server must bind to 127.0.0.1 only and require a random session token.

## Code

- Use strict TypeScript and never use `any`.
- Keep functions in `core` pure.
- Write small, focused files with clear names, and leave no dead code.
- Keep the code minimal. Tests, CI and security checks are always required and never count as "extra".

## Testing

- Every feature ships with Vitest tests.
- Use small, sanitized fixtures. Never use real prompts or real code.
- Cover malformed input, empty files and very large files.

## Workflow

- For each task, post a short plan and wait for approval, unless the task says it is pre-approved.
- Make small commits with clear messages.
- Run `pnpm verify` before saying a task is done. Never call a task done while checks fail.

## Report

End every task with a report of at most 15 lines: what changed, the result of `pnpm verify`, and anything uncertain.

## Tokens

- Don't re-read files you have already read in this session.
- Don't print large outputs.
- Keep replies short.
