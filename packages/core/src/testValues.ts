/** Why a secret looks like a value for tests or docs, which opens nothing. */
export type TestReason =
  "documentation" | "test-word" | "low-entropy" | "test-path";

/** Keys that the documentation of AWS and jwt.io prints for everyone, and many tests copy. */
const DOCUMENTATION = new Set([
  "AKIAIOSFODNN7EXAMPLE",
  "AKIAI44QH8DHBEXAMPLE",
  "ASIAIOSFODNN7EXAMPLE",
  "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  "je7MtGbClwBF/2Zp9Utk/h3yCo8nvbEXAMPLEKEY",
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
]);

export const isDocumentationKey = (value: string): boolean =>
  DOCUMENTATION.has(value);

/**
 * A whole word such as "test" or "dummy", or "EXAMPLE" and "xxxx" as docs write them.
 * Random letters rarely make a whole word, so a real key is not caught by chance.
 */
export const hasTestWord = (value: string): boolean =>
  /EXAMPLE|xxxx|XXXX/.test(value) ||
  /(?:^|[^a-z0-9])(?:test|fake|dummy|sample|example)(?=[^a-z0-9]|$)/i.test(
    value,
  );

/** Bits per character of the longest run of letters and digits. */
export function entropy(value: string): number {
  const runs = value.split(/[^A-Za-z0-9]+/);
  const body = runs.reduce((longest, run) =>
    run.length > longest.length ? run : longest,
  );
  const counts = new Map<string, number>();
  for (const char of body) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / body.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}

/** Random keys have 4 to 6 bits per character, "aaaa…" or "1234…" far fewer. */
const LOW_ENTROPY = 2.5;
const MIN_LENGTH = 8;

export const hasLowEntropy = (value: string): boolean =>
  value.length >= MIN_LENGTH && entropy(value) < LOW_ENTROPY;

export const isTestPath = (path: string): boolean =>
  /(?:^|[\\/])(?:tests?|__tests__|fixtures)[\\/]|\.(?:spec|test)\.[a-z0-9]+$/i.test(
    path,
  );

/** What the value itself tells. Where it was seen is up to the caller. */
export function testReasonOf(value: string): TestReason | null {
  if (isDocumentationKey(value)) return "documentation";
  if (hasTestWord(value)) return "test-word";
  return hasLowEntropy(value) ? "low-entropy" : null;
}
