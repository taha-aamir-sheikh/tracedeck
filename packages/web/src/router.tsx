import type { MouseEvent, ReactNode } from "react";
import { useSyncExternalStore } from "react";

const CHANGED = "tracedeck:navigate";

export function navigate(path: string): void {
  if (path === location.pathname) return;
  history.pushState(null, "", path);
  dispatchEvent(new Event(CHANGED));
}

function subscribe(listener: () => void): () => void {
  addEventListener("popstate", listener);
  addEventListener(CHANGED, listener);
  return () => {
    removeEventListener("popstate", listener);
    removeEventListener(CHANGED, listener);
  };
}

export const usePath = (): string =>
  useSyncExternalStore(subscribe, () => location.pathname);

export const sessionPath = (id: string): string =>
  `/sessions/${encodeURIComponent(id)}`;

interface LinkProps {
  readonly to: string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly current?: boolean;
  readonly onFollow?: () => void;
}

/** A normal link that changes the page without loading it again. */
export function Link({
  to,
  children,
  className,
  current,
  onFollow,
}: LinkProps) {
  const follow = (event: MouseEvent): void => {
    // Lets the browser open new tabs and windows as usual.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    event.stopPropagation();
    navigate(to);
    onFollow?.();
  };
  return (
    <a
      href={to}
      className={className}
      aria-current={current ? "page" : undefined}
      onClick={follow}
    >
      {children}
    </a>
  );
}
