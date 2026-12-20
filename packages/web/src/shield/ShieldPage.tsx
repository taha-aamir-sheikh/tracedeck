import type { SecretReport } from "@tracedeck/server";
import { useState } from "react";
import type { Loadable } from "../api.js";
import { count, dateTime } from "../format.js";
import { PlaceName, useNames } from "../names.js";
import { Link, sessionPath } from "../router.js";
import { CopyButton, Empty, Loaded, Section } from "../ui.js";
import { secretType } from "./secretTypes.js";

const FIRST_PLACES = 3;

const counted = (value: number, one: string, many: string): string =>
  `${count(value)} ${value === 1 ? one : many}`;

type Place = SecretReport["places"][number];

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
      <CopyButton
        label="Copy path"
        text={() => path}
        onFailure="Copying is blocked"
      />
    </li>
  );
}

function Finding({ finding }: { readonly finding: SecretReport }) {
  const [showsAll, setShowsAll] = useState(false);
  const { preview, sessions, firstSeen, lastSeen, places } = finding;
  const shown = showsAll ? places : places.slice(0, FIRST_PLACES);
  return (
    <li className="finding">
      <div className="finding-head">
        <code>{preview}</code>
        <p>
          seen {counted(finding.count, "time", "times")} in{" "}
          {counted(sessions, "session", "sessions")}
        </p>
        <p className="note">
          {firstSeen === lastSeen
            ? dateTime(firstSeen)
            : `${dateTime(firstSeen)} to ${dateTime(lastSeen)}`}
        </p>
      </div>
      <ul className="places">
        {shown.map((place) => (
          <PlaceRow key={place.file} place={place} />
        ))}
      </ul>
      {shown.length < places.length && (
        <button
          type="button"
          onClick={() => {
            setShowsAll(true);
          }}
        >
          Show all {count(places.length)} files
        </button>
      )}
    </li>
  );
}

/** Keeps the order of the server, which puts the most harmful types first. */
function byType(
  findings: readonly SecretReport[],
): (readonly [string, SecretReport[]])[] {
  const types = [...new Set(findings.map(({ type }) => type))];
  return types.map((type) => [
    type,
    findings.filter((finding) => finding.type === type),
  ]);
}

interface ShieldPageProps {
  readonly secrets: Loadable<readonly SecretReport[]>;
}

export const ShieldPage = ({ secrets }: ShieldPageProps) => (
  <>
    <div className="title-row">
      <h1>Secret Shield</h1>
      <p className="status-line" role="status">
        All time
        {secrets.data !== null &&
          ` · ${counted(secrets.data.length, "secret", "secrets")} found`}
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
        log, copy its path and delete the file yourself.
      </p>
      <p className="note">
        This finds common formats, not every possible secret. Images and Claude
        Code’s internal records are not searched. If a step shows only part of a
        long output, the secret can be in the hidden part.
      </p>
    </div>
    <Loaded state={secrets} what="the secrets in your logs" rows={8}>
      {(findings) =>
        findings.length === 0 ? (
          <Empty>No secrets found in these logs.</Empty>
        ) : (
          byType(findings).map(([type, items]) => {
            const { name, advice } = secretType(type);
            return (
              <Section
                key={type}
                title={name}
                note={`${count(items.length)} found`}
                className="secret-type"
              >
                <p className="advice">{advice}</p>
                <ul className="panel">
                  {items.map((finding, index) => (
                    <Finding key={index} finding={finding} />
                  ))}
                </ul>
              </Section>
            );
          })
        )
      }
    </Loaded>
  </>
);
