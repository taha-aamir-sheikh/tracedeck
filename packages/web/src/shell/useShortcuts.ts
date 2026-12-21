import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import { useNames } from "../names.js";
import { navigate } from "../router.js";

/** How long "g" waits for the letter that says where to go. */
const SEQUENCE_MS = 1000;

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target.closest("input:not([type=range]), select, textarea, dialog") !== null;

/** Listens to single keys, except while typing. Returns a stop function. */
export function onKeys(listener: (event: KeyboardEvent) => void): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!isTyping(event.target)) listener(event);
  };
  addEventListener("keydown", onKey);
  return () => {
    removeEventListener("keydown", onKey);
  };
}

export function useShortcuts(
  searchField: RefObject<HTMLInputElement | null>,
  openHelp: () => void,
): void {
  const { toggle } = useNames();
  const actions = useRef({ toggle, openHelp });
  useEffect(() => {
    actions.current = { toggle, openHelp };
  });

  useEffect(() => {
    let goPressedAt = -Infinity;
    return onKeys((event) => {
      const afterGo = event.timeStamp - goPressedAt < SEQUENCE_MS;
      goPressedAt = -Infinity;
      if (afterGo && event.key === "o") navigate("/");
      else if (afterGo && event.key === "s") navigate("/sessions");
      else if (afterGo && event.key === "p") navigate("/limits");
      else if (afterGo && event.key === "x") navigate("/shield");
      else if (event.key === "g") goPressedAt = event.timeStamp;
      else if (event.key === "h") actions.current.toggle();
      else if (event.key === "?") actions.current.openHelp();
      else if (event.key === "/") {
        // Otherwise the slash would be typed into the field.
        event.preventDefault();
        searchField.current?.focus();
      }
    });
  }, [searchField]);
}
