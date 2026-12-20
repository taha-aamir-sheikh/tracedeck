import { parseArgs } from "node:util";

const COMMANDS = ["summary", "sessions", "windows"] as const;
export type Command = (typeof COMMANDS)[number];

export interface Options {
  readonly command: Command;
  readonly days: number;
  readonly project: string | null;
  readonly json: boolean;
}

const DEFAULT_DAYS: Readonly<Record<Command, number>> = {
  summary: 30,
  sessions: 7,
  windows: 7,
};
const MAX_DAYS = 3650;

export const HELP = `Usage: tracedeck <command> [options]

Commands:
  summary    Totals, pace, limits reached and waste signals (last 30 days)
  sessions   One line per session (last 7 days)
  windows    Usage in each 5-hour window (last 7 days)

Options:
  --days <n>        Show the last n days
  --project <name>  Show only projects whose name contains this text
  --json            Print JSON
  --help            Show this help`;

/** Returns null when help is wanted, and throws an Error with a readable message. */
export function readOptions(args: readonly string[]): Options | null {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      days: { type: "string" },
      project: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help || args.length === 0) return null;
  const [name, ...extra] = positionals;
  const command = COMMANDS.find((known) => known === name);
  if (!command)
    throw new Error(name ? `Unknown command "${name}".` : "No command given.");
  if (extra.length > 0) throw new Error(`Unexpected "${extra.join(" ")}".`);
  const days =
    values.days === undefined ? DEFAULT_DAYS[command] : Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}.`);
  }
  return { command, days, project: values.project ?? null, json: values.json };
}
