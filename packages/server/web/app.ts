import type { SummaryData } from "@tracedeck/core";
import type { RunningSession } from "../src/running.js";

const number = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}

/** All log text goes through `textContent`, so it can never become HTML. */
function element(tag: string, text: string): HTMLElement {
  const created = document.createElement(tag);
  created.textContent = text;
  return created;
}

const minutes = (ms: number): string => `${Math.round(ms / 60_000)} min`;

function showSummary({ totals, fiveHourWindow, coverage }: SummaryData): void {
  const { tokens, valueUsd } = totals.usage;
  const rows = [
    ["Sessions", number.format(totals.sessions)],
    ["Prompts", number.format(totals.prompts)],
    ["Tool calls", number.format(totals.toolCalls)],
    ["Errors", number.format(totals.errors)],
    ["Active time", minutes(totals.activeMs)],
    ["Input tokens", number.format(tokens.input)],
    ["Output tokens", number.format(tokens.output)],
    ["API-equivalent value", dollars.format(valueUsd)],
    [
      "5-hour window",
      fiveHourWindow
        ? `${dollars.format(fiveHourWindow.usage.valueUsd)}, resets ${new Date(fiveHourWindow.end).toLocaleTimeString()}`
        : "none open",
    ],
  ] as const;
  byId("summary").replaceChildren(
    ...rows.flatMap(([name, value]) => [
      element("dt", name),
      element("dd", value),
    ]),
  );
  byId("coverage").textContent = coverage;
}

function showRunning(sessions: readonly RunningSession[]): void {
  const items = sessions.map((session) => {
    const item = element("li", "");
    const fill =
      session.contextFill === null
        ? "unknown"
        : `${Math.round(session.contextFill * 100)}%`;
    item.append(
      element("strong", session.project),
      element("div", session.task ?? "No prompt yet"),
      element(
        "small",
        `Context ${fill}, ${number.format(session.tokens.output)} output tokens, ${minutes(session.durationMs)} active`,
      ),
    );
    return item;
  });
  byId("running").replaceChildren(
    ...(items.length > 0 ? items : [element("li", "None right now")]),
  );
}

function showUpdated(at: string): void {
  const time = byId("updated");
  time.setAttribute("datetime", at);
  time.textContent = new Date(at).toLocaleTimeString();
}

async function loadSummary(): Promise<void> {
  const response = await fetch("/api/summary");
  if (!response.ok) throw new Error(`Summary failed: ${response.status}`);
  showSummary((await response.json()) as SummaryData);
}

const events = new EventSource("/api/live");
const connection = byId("connection");

events.addEventListener("open", () => {
  connection.textContent = "Live";
  loadSummary().catch(console.error);
});
events.addEventListener("error", () => {
  connection.textContent = "Disconnected";
});
events.addEventListener("changed", (event: MessageEvent<string>) => {
  showUpdated((JSON.parse(event.data) as { at: string }).at);
  loadSummary().catch(console.error);
});
events.addEventListener("running", (event: MessageEvent<string>) => {
  showRunning(JSON.parse(event.data) as RunningSession[]);
});
