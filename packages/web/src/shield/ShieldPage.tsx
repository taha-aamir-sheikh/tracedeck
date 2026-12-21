import type { DismissReason, SecretReport } from "@tracedeck/server";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import type { Loadable } from "../api.js";
import { putDismissal } from "../config.js";
import { count, dateTime } from "../format.js";
import { PlaceName, useNames } from "../names.js";
import { Link, sessionPath } from "../router.js";
import { CopyButton, Empty, Loaded } from "../ui.js";
import { secretType } from "./secretTypes.js";

type Group = "attention" | "maybe" | "test" | "examples" | "dismissed";

/** A value found only by a name such as DB_PASSWORD. Every known shape has a type of its own. */
const NAME_ONLY = "secret";

/** A real key must never be hidden by a guess, so only sure test values and name-only finds leave the first group. */
export const groupOf = ({ dismissed, test, type }: SecretReport): Group => {
  if (dismissed) return "dismissed";
  if (test !== null) return test === "documentation" ? "examples" : "test";
  return type === NAME_ONLY ? "maybe" : "attention";
};

export const needAttention = (secrets: readonly SecretReport[]): number =>
  secrets.filter((secret) => groupOf(secret) === "attention").length;

/** Each group's title, and its words in the summary for one finding and for more. */
const GROUPS: readonly (readonly [Group, string, string, string])[] = [
  ["attention", "Need attention", "needs attention", "need attention"],
  [
    "maybe",
    "Maybe: found by name only",
    "found by name only",
    "found by name only",
  ],
  [
    "test",
    "Look like test values",
    "looks like a test value",
    "look like test values",
  ],
  [
    "examples",
    "Example keys from documentation, safe",
    "example key",
    "example keys",
  ],
  ["dismissed", "Dismissed", "dismissed", "dismissed"],
];

const TEST_REASONS: Readonly<Record<string, string>> = {
  "test-word": "Has a word such as test, example or fake in it.",
  "low-entropy": "Too regular to be a random key.",
  "test-path": "Only seen in test folders or test files.",
  documentation: "A key that public documentation prints for everyone.",
};

const DISMISS_NAMES: Readonly<Record<DismissReason, string>> = {
  "test-value": "Test value",
  rotated: "Already rotated",
  "not-a-secret": "Not a secret",
};

const counted = (value: number, one: string, many: string): string =>
  `${count(value)} ${value === 1 ? one : many}`;

type Place = SecretReport["places"][number];

/** The real path is what a file manager needs, so it is copied also while names are hidden. */
function CopyPath({ path }: { readonly path: string }) {
  const { hidden } = useNames();
  return (
    <span className="copy-path">
      <CopyButton
        label="Copy path"
        text={() => path}
        onFailure="Copying is blocked"
      />
      {hidden && <small className="note">copies the real path</small>}
    </span>
  );
}

function PlaceRow({ place }: { readonly place: Place }) {
  const names = useNames();
  const { sessionId, project, path, step } = place;
  return (
    <li>
      <Link to={`${sessionPath(sessionId)}#step-${step}`}>
        Open step {count(step)}
      </Link>
      <span>
        <PlaceName name={names.project(project)} />
      </span>
      <span className="path">
        <PlaceName name={names.text(path, project)} />
      </span>
      <CopyPath path={path} />
    </li>
  );
}

interface RowProps {
  readonly finding: SecretReport;
  readonly csrf: string | null;
}

function Menu({ finding, csrf }: RowProps) {
  const { name } = secretType(finding.type, finding.preview);
  const [failed, setFailed] = useState(false);
  const first = finding.places[0];
  const dismiss = (reason: DismissReason | null): void => {
    if (csrf === null) return;
    setFailed(false);
    putDismissal(finding.id, reason, csrf).catch(() => {
      setFailed(true);
    });
  };
  return (
    <>
      {finding.dismissed ? (
        <button
          type="button"
          onClick={() => {
            dismiss(null);
          }}
        >
          Undo
        </button>
      ) : (
        <details className="menu">
          <summary aria-label={`More for ${name} ${finding.preview}`}>
            ⋯
          </summary>
          <div className="menu-items">
            {first && <CopyPath path={first.path} />}
            <p className="note">Dismiss as</p>
            {Object.entries(DISMISS_NAMES).map(([reason, label]) => (
              <button
                key={reason}
                type="button"
                onClick={() => {
                  dismiss(reason as DismissReason);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </details>
      )}
      {failed && (
        <p className="danger" role="alert">
          Could not save. Check that TraceDeck is still running.
        </p>
      )}
    </>
  );
}

function SecretRow({ finding, csrf }: RowProps) {
  const names = useNames();
  const [isOpen, setOpen] = useState(false);
  const { preview, places, lastSeen, test, dismissed } = finding;
  const { name, advice } = secretType(finding.type, preview);
  const projects = [...new Set(places.map(({ project }) => project))];
  const [first] = places;
  return (
    <li className="secret-row">
      <div className="secret-line">
        <span className="secret-name">{name}</span>
        <code>{preview}</code>
        <span className="secret-project">
          {projects[0] !== undefined && (
            <PlaceName name={names.project(projects[0])} />
          )}
          {projects.length > 1 && ` +${count(projects.length - 1)}`}
        </span>
        <span className="note">{dateTime(lastSeen)}</span>
        <span className="note">
          seen {counted(finding.count, "time", "times")}
        </span>
        {first && (
          <Link to={`${sessionPath(first.sessionId)}#step-${first.step}`}>
            Open step
          </Link>
        )}
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
          }}
        >
          {isOpen ? "Less" : "Details"}
        </button>
        <Menu finding={finding} csrf={csrf} />
      </div>
      {dismissed ? (
        <p className="note">
          Dismissed as {DISMISS_NAMES[dismissed.reason].toLowerCase()} on{" "}
          {dateTime(dismissed.at)}
        </p>
      ) : test === null ? (
        <p className="advice">{advice}</p>
      ) : (
        <p className="note">{TEST_REASONS[test]}</p>
      )}
      {isOpen && (
        <div className="secret-details">
          {(dismissed || test !== null) && <p className="advice">{advice}</p>}
          <ul className="places">
            {places.map((place) => (
              <PlaceRow key={place.file} place={place} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

interface GroupProps {
  readonly title: string;
  readonly items: readonly SecretReport[];
  readonly startsOpen: boolean;
  readonly csrf: string | null;
}

function SecretGroup({ title, items, startsOpen, csrf }: GroupProps) {
  const id = useId();
  const [isOpen, setOpen] = useState(startsOpen);
  return (
    <section className="secret-group" aria-labelledby={id}>
      <h2 id={id}>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => {
            setOpen(!isOpen);
          }}
        >
          <span aria-hidden="true">{isOpen ? "▾" : "▸"}</span> {title}{" "}
          <span className="count">{count(items.length)}</span>
        </button>
      </h2>
      {isOpen && (
        <ul className="panel">
          {items.map((finding) => (
            <SecretRow key={finding.id} finding={finding} csrf={csrf} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Groups({
  findings,
  csrf,
}: {
  readonly findings: readonly SecretReport[];
  readonly csrf: string | null;
}): ReactNode {
  if (findings.length === 0)
    return <Empty>No secrets found in these logs.</Empty>;
  return GROUPS.map(([group, title]) => {
    const items = findings.filter((finding) => groupOf(finding) === group);
    return (
      items.length > 0 && (
        <SecretGroup
          key={group}
          title={title}
          items={items}
          startsOpen={group === "attention"}
          csrf={csrf}
        />
      )
    );
  });
}

/** "3 need attention · 2 found by name only · 9 look like test values · 4 dismissed" */
export function summaryLine(findings: readonly SecretReport[]): string {
  const parts = GROUPS.flatMap(([group, , one, many]) => {
    const found = findings.filter((finding) => groupOf(finding) === group);
    return group === "attention" || found.length > 0
      ? [counted(found.length, one, many)]
      : [];
  });
  return parts.join(" · ");
}

interface ShieldPageProps {
  readonly secrets: Loadable<readonly SecretReport[]>;
  readonly csrf: string | null;
}

export const ShieldPage = ({ secrets, csrf }: ShieldPageProps) => (
  <>
    <div className="title-row">
      <h1>Secret Shield</h1>
      <p className="status-line" role="status">
        All time
        {secrets.data !== null && ` · ${summaryLine(secrets.data)}`}
      </p>
    </div>
    <div className="about">
      <p>
        These passwords, keys and tokens are in your Claude Code logs as plain
        text. TraceDeck shows only their first 4 and last 2 characters, or
        nothing of short ones, which count as one secret per type.
      </p>
      <p>
        TraceDeck is read-only. It never edits or deletes your logs. To remove a
        log, copy its path and delete the file yourself. Dismissing a secret
        only hides it here.
      </p>
      <p className="note">
        This finds common formats, not every possible secret. Images and Claude
        Code’s internal records are not searched. If a step shows only part of a
        long output, the secret can be in the hidden part.
      </p>
    </div>
    <Loaded state={secrets} what="the secrets in your logs" rows={8}>
      {(findings) => <Groups findings={findings} csrf={csrf} />}
    </Loaded>
  </>
);
