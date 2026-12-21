/** Every dollar value comes from list prices, so all of them are shown as estimates. */
export function usd(value: number): string {
  const digits = value >= 1000 ? 0 : 2;
  const text = value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `≈ ${text}`;
}

/** A session's value, saying so when some of its replies use a model with no known price. */
export function sessionValue({
  valueUsd,
  unpricedCalls,
}: {
  readonly valueUsd: number;
  readonly unpricedCalls: number;
}): string {
  if (unpricedCalls === 0) return usd(valueUsd);
  return valueUsd === 0 ? "price unknown" : `${usd(valueUsd)} + price unknown`;
}

export const count = (value: number): string => value.toLocaleString("en-US");

export const compact = (value: number): string =>
  value.toLocaleString("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  });

export const times = (value: number): string =>
  `${value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 })}×`;

export function percent(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}

export const ACTIVE_TIME = "Active time. Breaks over 5 min are not counted.";

export const API_PRICES =
  "What these tokens would cost at Anthropic's public API prices. Not a charge. Your plan price doesn't change.";

export function duration(ms: number): string {
  // Never more than the clock of a replay shows.
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  return minutes < 60
    ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const lowerCase = (text: string): string =>
  text.replace("AM", "am").replace("PM", "pm");

export const clock = (at: string): string =>
  lowerCase(
    new Date(at).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }),
  );

export const clockWithSeconds = (at: string): string =>
  lowerCase(new Date(at).toLocaleTimeString("en-US"));

export const dateTime = (at: string): string =>
  lowerCase(
    new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
  );

/** "just now", "5m ago", "2h ago" or "3d ago" */
export function ago(at: string, now: string): string {
  const minutes = Math.floor((Date.parse(now) - Date.parse(at)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

export const day = (at: number): string =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
