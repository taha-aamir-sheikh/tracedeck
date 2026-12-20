import { createHash } from "node:crypto";
import { findSecrets } from "./redact.js";

/** A secret in a text. The secret itself is never kept. */
export interface MaskedSecret {
  readonly type: string;
  /** The first 4 and last 2 characters, such as "AKIA••••••••Q7". */
  readonly preview: string;
  /** Tells equal secrets apart from others. Empty for short ones. */
  readonly print: string;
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
  if (value.length < SHORT) return { type, preview: DOTS, print: "" };
  return {
    type,
    preview: value.slice(0, 4) + DOTS + value.slice(-2),
    print: print(value),
  };
}

/** Keys that the documentation of AWS and jwt.io prints for everyone, and many tests copy. */
const EXAMPLES = new Set(
  [
    "AKIAIOSFODNN7EXAMPLE",
    "AKIAI44QH8DHBEXAMPLE",
    "ASIAIOSFODNN7EXAMPLE",
    "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    "je7MtGbClwBF/2Zp9Utk/h3yCo8nvbEXAMPLEKEY",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  ].map(print),
);

export const isExample = (secret: Pick<MaskedSecret, "print">): boolean =>
  EXAMPLES.has(secret.print);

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
    found.set(key, { ...item, count: (found.get(key)?.count ?? 0) + 1 });
  }
  return [...found.values()];
}
