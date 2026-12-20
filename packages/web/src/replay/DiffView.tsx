import type { Diff, DiffHunk } from "@tracedeck/core";
import { useState } from "react";
import { count } from "../format.js";
import { LogText } from "../names.js";

const FIRST_LINES = 40;

interface DiffLine {
  readonly kind: "added" | "removed" | "same" | "gap";
  readonly before: number | null;
  readonly after: number | null;
  readonly text: string;
}

const GAP: DiffLine = { kind: "gap", before: null, after: null, text: "…" };
const MARKS = { added: "+", removed: "-", same: " ", gap: " " };

const next = (line: number | null): number | null =>
  line === null ? null : line + 1;

function numbered({ oldStart, newStart, lines }: DiffHunk): DiffLine[] {
  let before = oldStart;
  let after = newStart;
  return lines.map((line) => {
    const shown = { before, after, text: line.slice(1) };
    const isAdded = line.startsWith("+");
    const isRemoved = line.startsWith("-");
    if (!isAdded) before = next(before);
    if (!isRemoved) after = next(after);
    if (isAdded) return { ...shown, kind: "added", before: null };
    if (isRemoved) return { ...shown, kind: "removed", after: null };
    return { ...shown, kind: "same" };
  });
}

interface DiffViewProps {
  readonly diff: Diff;
  readonly project: string;
}

/** A unified diff, built from plain text lines. */
export function DiffView({ diff, project }: DiffViewProps) {
  const [all, setAll] = useState(false);
  const lines = diff.hunks.flatMap((hunk, index) =>
    index === 0 ? numbered(hunk) : [GAP, ...numbered(hunk)],
  );
  const shown = all ? lines : lines.slice(0, FIRST_LINES);
  const left = lines.length - shown.length;
  return (
    <>
      <div className="code diff">
        {shown.map(({ kind, before, after, text }, index) => (
          <div key={index} className={kind}>
            <span className="line-number">{before}</span>
            <span className="line-number">{after}</span>
            <span className="mark">{MARKS[kind]}</span>
            <span className="line">
              <LogText text={text} project={project} />
            </span>
          </div>
        ))}
      </div>
      {left > 0 && (
        <button
          type="button"
          onClick={() => {
            setAll(true);
          }}
        >
          Show {count(left)} more lines
        </button>
      )}
      {left === 0 && diff.hiddenLines > 0 && (
        <p className="note">
          … {count(diff.hiddenLines)} more lines are too many to show
        </p>
      )}
    </>
  );
}
