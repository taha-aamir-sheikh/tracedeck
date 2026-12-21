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

export interface LinkOptions {
  readonly port: number;
  readonly open: boolean;
  /** Only with open: show the link itself, for browsers that cannot open the link file. */
  readonly printLink: boolean;
}

export interface ServeOptions extends LinkOptions {
  readonly command: "serve";
}

/** Asks a TraceDeck that already runs for a new sign-in link. */
interface OpenOptions extends LinkOptions {
  readonly command: "open";
}

export interface ExportOptions {
  readonly command: "export";
  readonly format: "csv" | "json";
  /** Usage per day instead of sessions. */
  readonly daily: boolean;
  readonly days: number;
  readonly project: string | null;
  readonly hideNames: boolean;
  /** A new file to write to, or null for the terminal. */
  readonly out: string | null;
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
  open       Sign in again: opens a TraceDeck that already runs
  summary    Totals, pace, limits reached and waste signals (last 30 days)
  sessions   One line per session (last 7 days)
  windows    Usage in each 5-hour window (last 7 days)
  export     Sessions, or usage per day, as CSV or JSON (last 30 days)
  statusline One line for Claude Code's status line

Options for the live page and open:
  --port <n>        Use this port (default ${DEFAULT_PORT})
  --no-open         Don't open the browser
  --print-link      With open: print the link instead of opening it.
                    Anyone who sees your terminal can then sign in.

Options for commands:
  --days <n>        Show the last n days
  --project <name>  Show only projects whose name contains this text
  --json            Print JSON

Options for export:
  --format <f>      csv or json
  --days <n>        Export the last n days
  --project <name>  Export only projects whose name contains this text
  --daily           Export usage per day instead of sessions
  --hide-names      Replace names of projects, folders and people
  --out <file>      Write to a new file instead of the terminal

Options for statusline:
  --setup           Show how to add it to Claude Code

  --help            Show this help
  --version         Show the version`;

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

function exportOptions(values: {
  readonly format?: string | undefined;
  readonly daily?: boolean | undefined;
  readonly days?: string | undefined;
  readonly project?: string | undefined;
  readonly "hide-names"?: boolean | undefined;
  readonly out?: string | undefined;
}): ExportOptions {
  const { format, daily, days, project, "hide-names": hide, out } = values;
  if (format !== "csv" && format !== "json")
    throw new Error("export needs --format csv or --format json.");
  if (out === "") throw new Error("--out needs a file name.");
  return {
    command: "export",
    format,
    daily: daily ?? false,
    days: wholeNumber("--days", days, 30, 1, MAX_DAYS),
    project: project ?? null,
    hideNames: hide ?? false,
    out: out ?? null,
  };
}

const OPTIONS = {
  days: { type: "string" },
  project: { type: "string" },
  json: { type: "boolean" },
  port: { type: "string" },
  "no-open": { type: "boolean" },
  "print-link": { type: "boolean" },
  format: { type: "string" },
  daily: { type: "boolean" },
  "hide-names": { type: "boolean" },
  out: { type: "string" },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
} as const;

/** Node's own messages name the option oddly, so they are said again more plainly. */
function parsed(args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      options: OPTIONS,
    });
  } catch (error) {
    const { code = "", message } = error as NodeJS.ErrnoException;
    const name = /'(-[^', ]+)/.exec(message)?.[1] ?? "An option";
    if (code === "ERR_PARSE_ARGS_UNKNOWN_OPTION")
      throw new Error(`Unknown option ${name}.`);
    if (code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE")
      throw new Error(
        message.includes("does not take")
          ? `${name} takes no value.`
          : `${name} needs a value, as in ${name} <value>.`,
      );
    throw error;
  }
}

/** Returns "help" or "version" if one is wanted, and throws an Error with a readable message. */
export function readOptions(
  args: readonly string[],
):
  | ReportOptions
  | ServeOptions
  | OpenOptions
  | ExportOptions
  | "help"
  | "version" {
  const { values, positionals } = parsed(args);
  const { days, project, json, port, "no-open": noOpen } = values;
  const printLink = values["print-link"];
  if (values.help) return "help";
  if (values.version) return "version";
  const [name, ...extra] = positionals;
  const { format, daily, "hide-names": hideNames, out } = values;
  if (name !== "export" && (format ?? daily ?? hideNames ?? out) !== undefined)
    throw new Error(
      "--format, --daily, --hide-names and --out work only with export.",
    );
  if (name !== "open" && printLink !== undefined)
    throw new Error("--print-link works only with open.");
  if (name === undefined || name === "open") {
    if ((days ?? project ?? json) !== undefined)
      throw new Error("--days, --project and --json need a report command.");
    if (extra.length > 0) throw new Error(`Unexpected "${extra.join(" ")}".`);
    return {
      command: name ?? "serve",
      port: wholeNumber("--port", port, DEFAULT_PORT, 1024, 65_535),
      open: !noOpen && !printLink,
      printLink: printLink ?? false,
    };
  }
  const command = COMMANDS.find((known) => known === name);
  if (!command && name !== "export")
    throw new Error(`Unknown command "${name}".`);
  if (extra.length > 0) throw new Error(`Unexpected "${extra.join(" ")}".`);
  if ((port ?? noOpen) !== undefined)
    throw new Error(
      "--port and --no-open work only without a command or with open.",
    );
  if (!command) {
    if (json !== undefined) throw new Error("Use --format json with export.");
    return exportOptions(values);
  }
  return {
    command,
    days: wholeNumber("--days", days, DEFAULT_DAYS[command], 1, MAX_DAYS),
    project: project ?? null,
    json: json ?? false,
  };
}
