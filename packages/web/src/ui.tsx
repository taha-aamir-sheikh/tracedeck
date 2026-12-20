import type { ReactNode } from "react";
import { useId } from "react";
import type { Loadable } from "./api.js";

interface SectionProps {
  readonly title: string;
  /** A short fact at the end of the title row. */
  readonly note?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Section({
  title,
  note,
  className = "",
  children,
}: SectionProps) {
  const id = useId();
  return (
    <section className={`section ${className}`} aria-labelledby={id}>
      <header className="section-head">
        <h2 id={id}>{title}</h2>
        {note !== undefined && <p className="note">{note}</p>}
      </header>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { readonly children: ReactNode }) => (
  <p className="empty">{children}</p>
);

export function Loading({
  what,
  rows = 3,
}: {
  readonly what: string;
  readonly rows?: number;
}) {
  return (
    <div className="loading" role="status">
      <span className="sr-only">Loading {what}</span>
      {Array.from({ length: rows }, (_row, index) => (
        <span key={index} className="loading-row" />
      ))}
    </div>
  );
}

export function Failed({
  what,
  onRetry,
}: {
  readonly what: string;
  readonly onRetry: () => void;
}) {
  return (
    <div className="failed" role="alert">
      <p>
        Could not load {what}. Check that TraceDeck is still running in your
        terminal.
      </p>
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

interface LoadedProps<T> {
  readonly state: Loadable<T>;
  readonly what: string;
  readonly rows?: number;
  readonly children: (data: T) => ReactNode;
}

/** Shows the loading or error state until there is data. */
export function Loaded<T>({ state, what, rows, children }: LoadedProps<T>) {
  if (state.failed) return <Failed what={what} onRetry={state.reload} />;
  if (state.data === null)
    return <Loading what={what} {...(rows === undefined ? {} : { rows })} />;
  return children(state.data);
}

/** A table that scrolls sideways inside its own panel when the screen is narrow. */
export function TablePanel({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="panel table-panel"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table>{children}</table>
    </div>
  );
}
