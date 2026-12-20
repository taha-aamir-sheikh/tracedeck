import type { SessionList, SessionRow } from "@tracedeck/server";
import { useState } from "react";
import type { Loadable } from "../api.js";
import { duration, percent } from "../format.js";
import { useNames, type Names } from "../names.js";
import { Link, sessionPath } from "../router.js";
import { Empty, Loaded, Section } from "../ui.js";

type Signal = SessionRow["waste"][number];

interface Finding {
  readonly session: SessionRow;
  readonly signal: Signal;
}

const PER_KIND = 2;
const KINDS = ["high-context", "repeated-failure", "long-session"] as const;

function severity(signal: Signal): number {
  if (signal.kind === "high-context") return signal.peakShare;
  return signal.kind === "repeated-failure" ? signal.failures : signal.activeMs;
}

/** The worst sessions of each kind, so one kind cannot crowd out the others. */
export function findings(sessions: readonly SessionRow[]): Finding[] {
  return KINDS.flatMap((kind) =>
    sessions
      .flatMap((session) => {
        const worst = session.waste
          .filter((signal) => signal.kind === kind)
          .sort((a, b) => severity(b) - severity(a))[0];
        return worst ? [{ session, signal: worst }] : [];
      })
      .sort((a, b) => severity(b.signal) - severity(a.signal))
      .slice(0, PER_KIND),
  );
}

function sentence({ session, signal }: Finding, names: Names): string {
  const { project, title } = session;
  const name = title === null ? "A session" : `“${names.text(title, project)}”`;
  const where = `${name} in ${names.project(project)}`;
  if (signal.kind === "high-context")
    return `${where} filled ${percent(signal.peakShare)} of its context window.`;
  if (signal.kind === "repeated-failure")
    return `${signal.tool} failed ${signal.failures} times in a row during ${where}.`;
  return `${where} ran for ${duration(signal.activeMs)} of active time.`;
}

function CopyButton({ command }: { readonly command: string }) {
  const [label, setLabel] = useState(`Copy ${command}`);
  const copy = (): void => {
    navigator.clipboard.writeText(command).then(
      () => {
        setLabel("Copied");
      },
      () => {
        setLabel(`Type ${command}`);
      },
    );
  };
  return (
    <button type="button" onClick={copy} aria-live="polite">
      {label}
    </button>
  );
}

function Action({ session, signal }: Finding) {
  if (signal.kind === "repeated-failure")
    return <Link to={sessionPath(session.id)}>Open replay</Link>;
  return (
    <CopyButton
      command={signal.kind === "high-context" ? "/compact" : "/clear"}
    />
  );
}

function Findings({ sessions }: Pick<SessionList, "sessions">) {
  const names = useNames();
  const found = findings(sessions);
  if (found.length === 0)
    return (
      <Empty>
        No full contexts, repeated failures or very long sessions in this
        period.
      </Empty>
    );
  return (
    <ul className="rows">
      {found.map((finding) => (
        <li key={`${finding.session.id}:${finding.signal.kind}`}>
          <p>{sentence(finding, names)}</p>
          <Action {...finding} />
        </li>
      ))}
    </ul>
  );
}

interface WorthPanelProps {
  readonly state: Loadable<SessionList>;
}

export const WorthPanel = ({ state }: WorthPanelProps) => (
  <Section title="Worth a look">
    <Loaded state={state} what="the sessions">
      {({ sessions }) => <Findings sessions={sessions} />}
    </Loaded>
  </Section>
);
