export interface Tokens {
  readonly input: number;
  readonly output: number;
  /** All cache writes. */
  readonly cacheWrite: number;
  /** The part of `cacheWrite` kept for 1 hour, which has its own price. */
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
}

export const NO_TOKENS: Tokens = {
  input: 0,
  output: 0,
  cacheWrite: 0,
  cacheWrite1h: 0,
  cacheRead: 0,
};

export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
  cacheRead: a.cacheRead + b.cacheRead,
});

/** Everything the model had to read for one reply. */
export const contextTokens = (tokens: Tokens): number =>
  tokens.input + tokens.cacheWrite + tokens.cacheRead;
