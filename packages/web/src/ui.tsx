import type { ReactNode } from "react";
import { useId, useState, useSyncExternalStore } from "react";
import type { Loadable } from "./api.js";
import { Link } from "./router.js";

/** Must match the smallest screens in the styles. */
const NARROW = "(width <= 640px)";

function onScreenChange(listener: () => void): () => void {
  const screen = matchMedia(NARROW);
  screen.addEventListener("change", listener);
  return () => {
    screen.removeEventListener("change", listener);
  };
}

/** Whether this is a phone, where tables become stacked rows. */
export const useNarrow = (): boolean =>
  useSyncExternalStore(onScreenChange, () => matchMedia(NARROW).matches);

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

interface StackRowProps {
  /** The whole row opens this page. */
  readonly to?: string;
  readonly title: ReactNode;
  /** Short facts below the title. */
  readonly facts: readonly string[];
  readonly value: ReactNode;
  readonly status: ReactNode;
}

/** A table row for small screens. */
export const StackRow = (props: StackRowProps) => (
  <li className="stack-row">
    <p className="stack-title">
      {props.to === undefined ? (
        props.title
      ) : (
        <Link to={props.to}>{props.title}</Link>
      )}
    </p>
    <div className="stack-side">{props.value}</div>
    <p className="note">{props.facts.join(" · ")}</p>
    <div className="stack-side">{props.status}</div>
  </li>
);

interface CopyButtonProps {
  readonly label: string;
  readonly text: () => string;
  /** Shown when the browser does not allow copying. */
  readonly onFailure: string;
  readonly disabled?: boolean;
}

export function CopyButton(props: CopyButtonProps) {
  const { label, text, onFailure, disabled = false } = props;
  const [result, setResult] = useState<string | null>(null);
  const copy = (): void => {
    navigator.clipboard.writeText(text()).then(
      () => {
        setResult("Copied");
      },
      () => {
        setResult(onFailure);
      },
    );
  };
  return (
    <button type="button" disabled={disabled} onClick={copy} aria-live="polite">
      {result ?? label}
    </button>
  );
}
