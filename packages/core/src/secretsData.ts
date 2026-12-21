import { iso, type ReportQuery } from "./reportQuery.js";
import { secretKey } from "./secrets.js";
import type { TestReason } from "./testValues.js";
import type { Session } from "./sessions.js";
import type { HiddenSecret } from "./summary.js";
import { stepNumbers } from "./stepIndex.js";

export interface SecretPlace {
  readonly sessionId: string;
  readonly project: string;
  /** The log file, as its path inside the projects folder. */
  readonly file: string;
  /** The first replay step that shows it, counting from 1. */
  readonly step: number;
  readonly count: number;
}

export interface SecretFinding {
  readonly type: string;
  readonly preview: string;
  /** Tells equal secrets apart, so a dismissal can name one. Empty for short ones. */
  readonly print: string;
  /** Set only if every sighting looks like a value for tests or docs. */
  readonly test: TestReason | null;
  readonly count: number;
  readonly sessions: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly places: readonly SecretPlace[];
}

/** Most harmful first: cloud and payment keys, then source control, then the rest. */
const SEVERITY = [
  "aws-key",
  "google-key",
  "stripe-key",
  "anthropic-key",
  "openai-key",
  "github-token",
  "npm-token",
  "slack-token",
  "service-token",
  "private-key",
  "connection-password",
  "url-password",
  "auth-header",
  "jwt",
  "secret",
];

const severityOf = (type: string): number => {
  const index = SEVERITY.indexOf(type);
  return index < 0 ? SEVERITY.length : index;
};

const sum = (items: readonly { readonly count: number }[]): number =>
  items.reduce((total, { count }) => total + count, 0);

interface Sighting extends HiddenSecret {
  readonly place: Omit<SecretPlace, "count">;
}

function sightingsIn({ id, project, logs }: Session): Sighting[] {
  if (logs.every(({ secrets }) => secrets.length === 0)) return [];
  const numberOf = stepNumbers(logs);
  return logs.flatMap(({ file, secrets }) =>
    secrets.map((secret) => ({
      ...secret,
      place: {
        sessionId: id,
        project,
        file,
        step: secret.step ? numberOf(secret.step) : 1,
      },
    })),
  );
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return [...groups.values()];
}

/**
 * When unsure, a secret needs attention: one real sighting is enough. A test folder calms only
 * a value found by its name, because real keys are often committed in test fixtures.
 */
function testReason(sightings: readonly Sighting[]): TestReason | null {
  const reasons = sightings.map(
    ({ type, test, inTestFile }) =>
      test ?? (inTestFile && type === "secret" ? "test-path" : null),
  );
  return reasons.every((reason) => reason !== null)
    ? (reasons[0] ?? null)
    : null;
}

function findingOf(sightings: readonly Sighting[]): SecretFinding[] {
  const byTime = [...sightings].sort((a, b) => a.at - b.at);
  const first = byTime[0];
  const last = byTime.at(-1);
  if (!first || !last) return [];
  // Resumed sessions copy old rows, which must not count again but are in both files.
  const unique = [...new Map(byTime.map((item) => [item.id, item])).values()];
  return [
    {
      type: first.type,
      preview: first.preview,
      print: first.print,
      test: testReason(byTime),
      count: sum(unique),
      sessions: new Set(byTime.map(({ place }) => place.sessionId)).size,
      firstSeen: iso(first.at),
      lastSeen: iso(last.at),
      places: groupBy(byTime, ({ place }) => place.file).flatMap((items) =>
        items[0] ? [{ ...items[0].place, count: sum(items) }] : [],
      ),
    },
  ];
}

/** Every secret in the logs of the chosen project, over all time, as masked previews only. */
export const secretsData = ({ selected }: ReportQuery): SecretFinding[] =>
  groupBy(selected.flatMap(sightingsIn), secretKey)
    .flatMap(findingOf)
    .sort(
      (a, b) => severityOf(a.type) - severityOf(b.type) || b.count - a.count,
    );
