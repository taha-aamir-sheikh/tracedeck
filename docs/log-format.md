# Claude Code log format

This describes what TraceDeck reads from Claude Code's logs. Anthropic does not document the format and it changes between versions, so everything here was observed in real logs (checked 2026-12-20). Every example is made up.

## Files

Logs are JSONL files (one JSON object per line) under `~/.claude/projects/`:

```
<folder>/<session id>.jsonl                      the main session
<folder>/<session id>/subagents/agent-<id>.jsonl   one file per subagent
```

- `<folder>` is the path where the session started, with separators and other special characters replaced by `-`. `/work/my-app` becomes `-work-my-app`. This cannot be reversed reliably, so TraceDeck uses the logged `cwd` and needs the folder name only when a log has no `cwd`.
- Claude Code adds rows at the end. The last row can be half written while a session is running.
- Files can reach gigabytes and single rows can reach several megabytes, mostly from tool results.

## Row types

TraceDeck reads `user`, `assistant` and `system` rows. In `attachment` rows (files and notes that Claude Code adds to the context) it only searches for secrets. It skips all others, such as `queue-operation`, `file-history-snapshot`, `api-request-blob`, `mode` and `ai-title`.

Fields shared by the three types it reads:

| Field         | Meaning                                                     |
| ------------- | ----------------------------------------------------------- |
| `uuid`        | Row id. A resumed session copies old rows with the same id. |
| `timestamp`   | ISO 8601 in UTC                                             |
| `sessionId`   | Session id. Subagent rows carry their parent's id.          |
| `cwd`         | Working folder, which can change during a session           |
| `isSidechain` | `true` in subagent logs                                     |

## Replies (`assistant`)

```json
{
  "type": "assistant",
  "uuid": "row-2",
  "timestamp": "2026-01-05T09:00:05.000Z",
  "sessionId": "session-1",
  "cwd": "/work/shop",
  "attributionPlugin": "example-plugin",
  "message": {
    "id": "msg_example",
    "model": "claude-opus-5-5",
    "content": [
      {
        "type": "tool_use",
        "id": "toolu_example",
        "name": "Edit",
        "input": { "file_path": "/work/shop/cart.ts" }
      }
    ],
    "usage": {
      "input_tokens": 10,
      "output_tokens": 200,
      "cache_creation_input_tokens": 3000,
      "cache_creation": {
        "ephemeral_5m_input_tokens": 0,
        "ephemeral_1h_input_tokens": 3000
      },
      "cache_read_input_tokens": 40000
    }
  }
}
```

- **One reply is several rows.** Each content block gets its own row, with the same `message.id` and the same `usage`. Adding up every row counts tokens several times, so TraceDeck counts each `message.id` once.
- Context size for a reply is `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`.
- `attributionPlugin` appears only on replies that a plugin's skill led to. A plugin that works in another way, such as through hooks, can be active without appearing.
- `model` is `<synthetic>` on messages that Claude Code wrote itself. They have no usage.

## Prompts and tool results (`user`)

A `user` row is a tool result if its content has a `tool_result` block:

```json
{
  "type": "user",
  "uuid": "row-3",
  "timestamp": "2026-01-05T09:00:06.000Z",
  "message": {
    "role": "user",
    "content": [
      {
        "type": "tool_result",
        "tool_use_id": "toolu_example",
        "is_error": true,
        "content": "Example error"
      }
    ]
  }
}
```

- `is_error` can be `true`, `false` or missing. Missing means the call worked.
- `toolDenialKind` (for example `user-rejected` or `cancelled`) marks a call that was blocked or stopped. TraceDeck does not count these as errors.

Other `user` rows hold text, as a string or as `text` blocks. Only some were typed by a person:

| Row                                      | Typed?                                              |
| ---------------------------------------- | --------------------------------------------------- |
| `origin.kind` is `human`                 | Yes                                                 |
| Any other `origin.kind`                  | No. Examples are `task-notification` and `peer`.    |
| `isMeta` or `isCompactSummary` is `true` | No                                                  |
| No `origin`                              | Yes, unless it starts with one of the markers below |

Markers for text nobody typed: `<command-name>`, `<local-command-…>`, `<task-notification>` and `[Request interrupted`. Blocks that start with `<ide_` are editor context, so their words are not counted.

## Errors and limits

A request that failed for good is an `assistant` row with `isApiErrorMessage: true`. When a plan limit was reached, `error` is `rate_limit`:

```json
{
  "type": "assistant",
  "uuid": "row-4",
  "timestamp": "2026-01-05T12:30:00.000Z",
  "error": "rate_limit",
  "isApiErrorMessage": true,
  "quotaLimits": {
    "status": "rejected",
    "rateLimitType": "five_hour",
    "resetsAt": 1767618000
  }
}
```

- `resetsAt` is in seconds. `rateLimitType` was `five_hour` or `seven_day`.
- Retries against the same limit add more rows, so TraceDeck merges rows with the same type and reset time.
- `system` rows with subtype `api_error` are retries that may still succeed. They are not counted.

## 5-hour windows

Logs record a window's reset time only when its limit was reached. In those windows, the start (5 hours before the reset) was almost always the first reply's time rounded down to 10 minutes. TraceDeck estimates all other windows that way and labels them `estimated`.

## What the logs do not show

- Usage on other computers, on claude.ai or in other apps
- The plan, or how much of a limit is left
- Some small background requests, so totals can be slightly below Claude Code's own cost figure
