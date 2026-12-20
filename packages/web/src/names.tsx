import type { ProjectUse } from "@tracedeck/core";
import type { ReactNode } from "react";
import { createContext, useContext, useMemo, useState } from "react";

export interface Names {
  readonly hidden: boolean;
  readonly toggle: () => void;
  readonly project: (name: string) => string;
  /** Masks names and paths in text from a session of this project. */
  readonly text: (text: string, project: string) => string;
}

type Place = Pick<ProjectUse, "project" | "folder">;

const STORAGE_KEY = "tracedeck:hide-names";

const PATHS =
  /(?:[a-z]:|~|\.{1,2})?(?:[\\/][^\s\\/"'`<>|:*?()[\]]+)+[\\/]?|[\w.@-]+(?:[\\/][\w.@-]+)+[\\/]?|[\w-]+\.[a-z]\w{0,9}\b/gi;
/** Folder names that nearly everyone has, so they give nothing away. */
const COMMON_FOLDERS = new Set(
  "users home documents desktop downloads github gitlab projects project repos repo code work dev src var opt tmp mnt onedrive".split(
    " ",
  ),
);

/** A, B, ... Z, AA, AB, ... */
function letters(index: number): string {
  const last = String.fromCharCode(65 + (index % 26));
  return index < 26 ? last : letters(Math.floor(index / 26) - 1) + last;
}

/** Finds a name as a whole word, also when "my-app" is written as "my app" or "myapp". */
function wholeWord(name: string): RegExp {
  const parts = name
    .split(/[-_\s]+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${parts.join("[-_\\s]?")}(?![\\p{L}\\p{N}])`,
    "giu",
  );
}

export function maskNames(
  places: readonly Place[],
): Pick<Names, "project" | "text"> {
  const labels = new Map(
    [...new Set(places.map(({ project }) => project))]
      .sort()
      .map((name, index) => [name, `Project ${letters(index)}`]),
  );
  const words = new Map<string, string>();
  for (const { folder } of places)
    for (const part of (folder ?? "").split(/[\\/]+/))
      if (part.length > 2 && !COMMON_FOLDERS.has(part.toLowerCase()))
        words.set(part, "[folder]");
  for (const [name, label] of labels) {
    words.set(name, label);
    const last = name.split("/").at(-1);
    if (last) words.set(last, label);
  }
  const patterns = [...words]
    .sort(([a], [b]) => b.length - a.length)
    .map(([word, label]) => [wholeWord(word), label] as const);
  return {
    project: (name) => labels.get(name) ?? "Project ?",
    text: (text, project) =>
      // Until a project is known its name cannot be found in the text.
      labels.has(project)
        ? patterns.reduce(
            (masked, [pattern, label]) => masked.replace(pattern, label),
            text.replace(PATHS, "[path]"),
          )
        : "Hidden",
  };
}

const SHOW_ALL: Pick<Names, "project" | "text"> = {
  project: (name) => name,
  text: (text) => text,
};

export const NamesContext = createContext<Names>({
  ...SHOW_ALL,
  hidden: false,
  toggle: () => undefined,
});

export const useNames = (): Names => useContext(NamesContext);

export function NamesProvider({
  places,
  children,
}: {
  readonly places: readonly Place[];
  readonly children: ReactNode;
}) {
  const [hidden, setHidden] = useState(
    () => localStorage.getItem(STORAGE_KEY) === "1",
  );
  const names = useMemo(
    () => ({
      ...(hidden ? maskNames(places) : SHOW_ALL),
      hidden,
      toggle: () => {
        localStorage.setItem(STORAGE_KEY, hidden ? "0" : "1");
        setHidden(!hidden);
      },
    }),
    [hidden, places],
  );
  return <NamesContext value={names}>{children}</NamesContext>;
}
