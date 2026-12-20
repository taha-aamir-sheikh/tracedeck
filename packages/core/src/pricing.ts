import { createRequire } from "node:module";
import type { Call } from "./summary.js";
import { addTokens, contextTokens, NO_TOKENS, type Tokens } from "./tokens.js";

interface Price {
  readonly input: number;
  readonly output: number;
  readonly cacheWrite5m: number;
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
}

interface ModelInfo {
  readonly contextWindow: number;
  readonly price: Price;
  readonly longPrompt?: { readonly overTokens: number; readonly price: Price };
}

interface Pricing {
  readonly source: string;
  readonly checkedOn: string;
  readonly models: Readonly<Record<string, ModelInfo>>;
  /** USD per month, billed monthly. */
  readonly plans: Readonly<Record<string, number>>;
}

// `require` because importing JSON prints an experimental warning on Node 20.
export const PRICING = createRequire(import.meta.url)(
  "../pricing.json",
) as Pricing;

/** Finds a model by its logged id, with or without a date such as "-20260401". */
export function modelInfo(model: string): ModelInfo | null {
  const id = model.replace(/-\d{8}$/, "");
  return Object.hasOwn(PRICING.models, id)
    ? (PRICING.models[id] ?? null)
    : null;
}

/** What this reply would cost on the API in USD, or null if the model has no known price. */
export function callValue({ model, tokens }: Call): number | null {
  const info = modelInfo(model);
  if (!info) return null;
  const long = info.longPrompt;
  const price =
    long && contextTokens(tokens) > long.overTokens ? long.price : info.price;
  return (
    (tokens.input * price.input +
      tokens.output * price.output +
      (tokens.cacheWrite - tokens.cacheWrite1h) * price.cacheWrite5m +
      tokens.cacheWrite1h * price.cacheWrite1h +
      tokens.cacheRead * price.cacheRead) /
    1_000_000
  );
}

export interface Usage {
  readonly calls: number;
  readonly tokens: Tokens;
  readonly valueUsd: number;
  /** Replies left out of `valueUsd` because their model has no known price. */
  readonly unpricedCalls: number;
}

export function usageOf(calls: readonly Call[]): Usage {
  const values = calls.map(callValue);
  return {
    calls: calls.length,
    tokens: calls.reduce(
      (total, call) => addTokens(total, call.tokens),
      NO_TOKENS,
    ),
    valueUsd: values.reduce<number>((total, value) => total + (value ?? 0), 0),
    unpricedCalls: values.filter((value) => value === null).length,
  };
}

/** Usage from `start` up to, but not including, `end`. */
export const usageBetween = (
  calls: readonly Call[],
  start: number,
  end: number,
): Usage => usageOf(calls.filter((call) => call.at >= start && call.at < end));
