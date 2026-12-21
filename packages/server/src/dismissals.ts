import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { hasExactly, isMissing, isRecord, parseJson } from "./config.js";
import { writePrivateFile } from "./privateFile.js";

export const DISMISS_REASONS = [
  "test-value",
  "rotated",
  "not-a-secret",
] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];

export interface Dismissal {
  readonly reason: DismissReason;
  readonly at: string;
}

interface DismissFile {
  readonly salt: string;
  /** By salted hash of the secret's type and fingerprint. */
  readonly dismissed: Readonly<Record<string, Dismissal>>;
}

const ID = /^[0-9a-f]{64}$/;
const SALT = /^[0-9a-f]{64}$/;

export const isDismissId = (value: unknown): value is string =>
  typeof value === "string" && ID.test(value);

const parseReason = (value: unknown): DismissReason | null =>
  DISMISS_REASONS.find((reason) => reason === value) ?? null;

function parseDismissal(value: unknown): Dismissal | null {
  if (!isRecord(value) || !hasExactly(value, ["reason", "at"])) return null;
  const reason = parseReason(value["reason"]);
  const at = value["at"];
  return reason && typeof at === "string" && !Number.isNaN(Date.parse(at))
    ? { reason, at }
    : null;
}

export function parseDismissFile(value: unknown): DismissFile | null {
  if (!isRecord(value) || !hasExactly(value, ["salt", "dismissed"]))
    return null;
  const { salt, dismissed } = value;
  if (typeof salt !== "string" || !SALT.test(salt) || !isRecord(dismissed))
    return null;
  const items: Record<string, Dismissal> = {};
  for (const [id, item] of Object.entries(dismissed)) {
    const dismissal = parseDismissal(item);
    if (!isDismissId(id) || !dismissal) return null;
    items[id] = dismissal;
  }
  return { salt, dismissed: items };
}

/** What a page sends to dismiss a secret, or to undo that with a null reason. */
export function parseDismissRequest(
  value: unknown,
): { readonly id: string; readonly reason: DismissReason | null } | null {
  if (!isRecord(value) || !hasExactly(value, ["id", "reason"])) return null;
  const { id } = value;
  const reason = parseReason(value["reason"]);
  if (!isDismissId(id) || (reason === null && value["reason"] !== null))
    return null;
  return { id, reason };
}

/**
 * Secrets that the user dismissed. The file holds a random salt and salted hashes only,
 * never a secret, a part of one or its fingerprint, and it is not in the Claude Code logs.
 */
export class Dismissals {
  readonly #path: string;
  #file: DismissFile;

  private constructor(path: string, file: DismissFile) {
    this.#path = path;
    this.#file = file;
  }

  /** A missing or broken file counts as no dismissals. It is written on the first one. */
  static async open(
    path: string,
    warn: (message: string) => void,
  ): Promise<Dismissals> {
    const fresh = { salt: randomBytes(32).toString("hex"), dismissed: {} };
    try {
      const file = parseDismissFile(parseJson(await readFile(path, "utf8")));
      if (!file) warn(`${path} is not valid. Dismissed secrets show again.`);
      return new Dismissals(path, file ?? fresh);
    } catch (error) {
      if (!isMissing(error)) warn(`Could not read ${path}.`);
      return new Dismissals(path, fresh);
    }
  }

  idOf(type: string, print: string): string {
    return createHash("sha256")
      .update(`${this.#file.salt}\n${type}\n${print}`)
      .digest("hex");
  }

  get(id: string): Dismissal | null {
    return this.#file.dismissed[id] ?? null;
  }

  /** Nothing changes if the file cannot be written. */
  async set(
    id: string,
    reason: DismissReason | null,
    now: number,
  ): Promise<void> {
    const others = Object.fromEntries(
      Object.entries(this.#file.dismissed).filter(([key]) => key !== id),
    );
    const dismissed =
      reason === null
        ? others
        : { ...others, [id]: { reason, at: new Date(now).toISOString() } };
    const file = { salt: this.#file.salt, dismissed };
    await writePrivateFile(this.#path, `${JSON.stringify(file, null, 2)}\n`);
    this.#file = file;
  }
}
