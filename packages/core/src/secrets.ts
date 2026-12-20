import { createHash } from "node:crypto";
import { findSecrets } from "./redact.js";
import { testReasonOf, type TestReason } from "./testValues.js";

/** A secret in a text. The secret itself is never kept. */
export interface MaskedSecret {
  readonly type: string;
  /** The first 4 and last 2 characters, such as "AKIA••••••••Q7". */
  readonly preview: string;
  /** Tells equal secrets apart from others. Empty for short ones. */
  readonly print: string;
  /** Set if the value looks like one for tests or docs. */
  readonly test: TestReason | null;
  readonly count: number;
}

const DOTS = "••••••••";
/** The ends of a shorter secret would give too much away, and a hash of it could be guessed. */
const SHORT = 16;

/** A key keeps its fingerprint whether or not a log escapes its line breaks. */
const keyBody = (key: string): string =>
  key.replace(/-----[^-]*-----|\\[nr]|\s/g, "");

const print = (value: string): string =>
  createHash("sha256").update(value).digest("hex").slice(0, 12);

function masked(type: string, secret: string): Omit<MaskedSecret, "count"> {
  const value = type === "private-key" ? keyBody(secret) : secret;
  const test = testReasonOf(value);
  if (value.length < SHORT) return { type, preview: DOTS, print: "", test };
  return {
    type,
    preview: value.slice(0, 4) + DOTS + value.slice(-2),
    print: print(value),
    test,
  };
}

export const secretKey = ({
  type,
  print,
}: Pick<MaskedSecret, "type" | "print">): string => `${type}:${print}`;

/** Finds what `redact` hides in a text, once per secret. */
export function maskedSecrets(text: string): MaskedSecret[] {
  const found = new Map<string, MaskedSecret>();
  for (const { type, secret } of findSecrets(text)) {
    const item = masked(type, secret);
    const key = secretKey(item);
    const known = found.get(key);
    found.set(key, {
      ...item,
      // Short secrets share a key, and one test value must not hide a real one.
      test: known && known.test !== item.test ? null : item.test,
      count: (known?.count ?? 0) + 1,
    });
  }
  return [...found.values()];
}
