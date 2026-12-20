import { parseArgs } from "node:util";
import { DEFAULT_PORT } from "@tracedeck/server";

const COMMANDS = ["summary", "sessions", "windows"] as const;
export type Command = (typeof COMMANDS)[number];

export interface ReportOptions {
  readonly command: Command;
  readonly days: number;
  readonly project: string | null;
  readonly json: boolean;
}

export interface ServeOptions {
  readonly command: "serve";
  readonly port: number;
  readonly open: boolean;
}

const DEFAULT_DAYS: Readonly<Record<Command, number>> = {
  summary: 30,
  sessions: 7,
  windows: 7,
};
const MAX_DAYS = 3650;

export const HELP = `Usage: tracedeck [command] [options]

Without a command, TraceDeck opens a live page in your browser.

Commands:
  summary    Totals, pace, limits reached and waste signals (last 30 days)
  sessions   One line per session (last 7 days)
  windows    Usage in each 5-hour window (last 7 days)

Options for the live page:
  --port <n>        Use this port (default ${DEFAULT_PORT})
  --no-open         Don't open the browser

Options for commands:
  --days <n>        Show the last n days
  --project <name>  Show only projects whose name contains this text
  --json            Print JSON

  --help            Show this help`;

function wholeNumber(
  name: string,
  text: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const value = text === undefined ? fallback : Number(text);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return value;
}

/** Returns null when help is wanted, and throws an Error with a readable message. */
export function readOptions(
  args: readonly string[],
): ReportOptions | ServeOptions | null {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      days: { type: "string" },
      project: { type: "string" },
      json: { type: "boolean" },
      port: { type: "string" },
      "no-open": { type: "boolean" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const { days, project, json, port, "no-open": noOpen } = values;
  if (values.help) return null;
  const [name, ...extra] = positionals;
  if (name === undefined) {
    if ((days ?? project ?? json) !== undefined)
      throw new Error("--days, --project and --json need a command.");
    return {
      command: "serve",
      port: wholeNumber("--port", port, DEFAULT_PORT, 1024, 65_535),
      open: !noOpen,
    };
  }
  const command = COMMANDS.find((known) => known === name);
  if (!command) throw new Error(`Unknown command "${name}".`);
  if (extra.length > 0) throw new Error(`Unexpected "${extra.join(" ")}".`);
  if ((port ?? noOpen) !== undefined)
    throw new Error("--port and --no-open work only without a command.");
  return {
    command,
    days: wholeNumber("--days", days, DEFAULT_DAYS[command], 1, MAX_DAYS),
    project: project ?? null,
    json: json ?? false,
  };
}
