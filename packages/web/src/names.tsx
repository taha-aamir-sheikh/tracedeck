import { maskNames, type Mask, type Place } from "@tracedeck/core/mask";
import { hasLookAlikes } from "@tracedeck/core/unicode";
import type { ReactNode } from "react";
import { createContext, memo, useContext, useMemo, useState } from "react";

export interface Names extends Mask {
  readonly hidden: boolean;
  readonly toggle: () => void;
}

const STORAGE_KEY = "tracedeck:hide-names";
const HIDDEN_SECRET = /\[hidden:([a-z-]+)\]/;

const SHOW_ALL: Mask = {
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

interface LogTextProps {
  readonly text: string;
  readonly project: string;
}

/** Text from a log, as plain text. Hidden secrets stand out, and names are masked if asked. */
export const LogText = memo(function LogText({ text, project }: LogTextProps) {
  const names = useNames();
  // Splitting by a group gives normal text and secret types in turn.
  return text.split(HIDDEN_SECRET).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="secret">
        [hidden: {part}]
      </span>
    ) : (
      part !== "" && names.text(part, project)
    ),
  );
});

/** A project name or file path, with a warning if letters of another alphabet imitate Latin ones. */
export const PlaceName = ({ name }: { readonly name: string }) => (
  <>
    {name}
    {hasLookAlikes(name) && (
      <>
        {" "}
        <span
          className="look-alike"
          title="Some letters here come from another alphabet but look like Latin ones"
        >
          look-alike letters
        </span>
      </>
    )}
  </>
);
