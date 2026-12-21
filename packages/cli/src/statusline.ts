import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SavedStatus } from "@tracedeck/server/status";

// Claude Code runs this after every reply, so this file loads nothing but Node's own modules.

const NAME = "TraceDeck";
/** A saved share of the window is too low once more was used since. */
const FRESH_MS = 10 * 60_000;
/** Claude Code sends its data at once, so a longer wait means that none will come. */
const INPUT_MS = 500;

/** The same path as in the server package, which takes several ms to find and load. */
export const savedStatusPath = (home: string): string =>
  join(home, ".tracedeck", "status.json");

type Json = Readonly<Record<string, unknown>>;

const asRecord = (value: unknown): Json =>
  typeof value === "object" && value !== null ? (value as Json) : {};

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Formatted by hand, because loading the language data of `Intl` takes time. */
function clock(at: number): string {
  const date = new Date(at);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "am" : "pm"}`;
}

/** The same active time as on the page, if a running TraceDeck saved it a moment ago. */
function activeOf(input: Json, saved: Json, now: number): string | null {
  const id = input["session_id"];
  const { savedAt, activeMs } = saved as Partial<SavedStatus>;
  const at = asNumber(savedAt);
  const all = asRecord(activeMs);
  if (at === null || now - at >= FRESH_MS) return null;
  if (typeof id !== "string" || !Object.hasOwn(all, id)) return null;
  const ms = asNumber(all[id]);
  if (ms === null) return null;
  const minutes = Math.floor(ms / 60_000);
  return minutes < 60
    ? `active ${minutes}m`
    : `active ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

interface Window {
  readonly label: string;
  readonly end: number | null;
}

/** Claude Code knows the exact share. Without it, what TraceDeck saved a moment ago is used. */
function windowOf(input: Json, saved: Json, now: number): Window | null {
  const exact = asRecord(asRecord(input["rate_limits"])["five_hour"]);
  const percent = asNumber(exact["used_percentage"]);
  const resetsAt = asNumber(exact["resets_at"]);
  if (percent !== null && (resetsAt === null || resetsAt * 1000 > now))
    return {
      label: `${Math.round(percent)}%`,
      end: resetsAt === null ? null : resetsAt * 1000,
    };
  const { savedAt, windowEnd, windowShare } = saved as Partial<SavedStatus>;
  const at = asNumber(savedAt);
  const end = asNumber(windowEnd);
  const share = asNumber(windowShare);
  return at !== null &&
    end !== null &&
    share !== null &&
    now - at < FRESH_MS &&
    now < end
    ? { label: `≈${Math.round(share * 100)}%`, end }
    : null;
}

/** Builds the line from Claude Code's data and the saved status. Either can be missing. */
export function statusLine(
  inputText: string,
  savedText: string,
  now: number,
): string {
  const input = asRecord(parse(inputText));
  const saved = asRecord(parse(savedText));
  const window = windowOf(input, saved, now);
  const context = asNumber(
    asRecord(input["context_window"])["used_percentage"],
  );
  const value = asNumber(asRecord(input["cost"])["total_cost_usd"]);
  return [
    NAME,
    window && `window ${window.label}`,
    window?.end && `resets ${clock(window.end)}`,
    context !== null && `ctx ${Math.round(context)}%`,
    activeOf(input, saved, now),
    // Not a bill: what the session's tokens would cost at API prices.
    value !== null && `≈$${value.toFixed(2)} at API prices`,
  ]
    .filter(Boolean)
    .join(" · ");
}

async function readInput(input: NodeJS.ReadStream): Promise<string> {
  if (input.isTTY) return "";
  let text = "";
  const timer = setTimeout(() => input.destroy(), INPUT_MS);
  try {
    input.setEncoding("utf8");
    for await (const chunk of input) text += String(chunk);
  } catch {
    // What has arrived by now may still be complete.
  }
  clearTimeout(timer);
  return text;
}

/** Never fails, because Claude Code would show an empty line then. */
export async function readStatusLine(
  home: string,
  input: NodeJS.ReadStream,
): Promise<string> {
  try {
    const [inputText, savedText] = await Promise.all([
      readInput(input),
      readFile(savedStatusPath(home), "utf8").catch(() => ""),
    ]);
    return statusLine(inputText, savedText, Date.now());
  } catch {
    return NAME;
  }
}

/** Forward slashes work in every shell that Claude Code uses, also on Windows. */
function commandFor(script: string): string {
  const path = script.replaceAll("\\", "/");
  return path.includes("/_npx/")
    ? "tracedeck statusline"
    : `node "${path}" statusline`;
}

/** Explains how to turn the status line on. TraceDeck never changes Claude Code's settings. */
export function statusLineSetup(script: string): string {
  const command = commandFor(script);
  const install = [
    "First install TraceDeck, because npx starts too slowly for a status line:",
    "",
    "  npm install -g tracedeck",
    "",
  ];
  return [
    ...(command.startsWith("node") ? [] : install),
    "Add this to ~/.claude/settings.json, next to the settings that are there.",
    'It replaces a "statusLine" you already have. TraceDeck never changes that',
    "file itself.",
    "",
    JSON.stringify({ statusLine: { type: "command", command } }, null, 2),
    "",
    "The line shows how full your 5-hour window is and when it resets, how full",
    "the context of this session is, and what this session would cost on the API.",
    "The window part shows when Claude Code sends it, or when the TraceDeck",
    "dashboard ran in the last 10 minutes.",
  ].join("\n");
}
