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
  className = "",
  children,
}: {
  readonly label: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className={`panel table-panel ${className}`}
      role="region"
      aria-label={`${label} table`}
      tabIndex={0}
    >
      <table>{children}</table>
    </div>
  );
}

interface TipProps {
  readonly text: string;
  readonly className?: string;
  readonly children: ReactNode;
}

const TIP_HALF_WIDTH = 160;

interface Point {
  readonly left: number;
  readonly top: number;
}

const below = (box: DOMRect): Point => ({
  left: Math.min(
    Math.max(box.left + box.width / 2, TIP_HALF_WIDTH),
    innerWidth - TIP_HALF_WIDTH,
  ),
  top: box.bottom + 6,
});

/**
 * A tooltip that shows at once on hover and on keyboard focus of the element that gets
 * `handlers`. It is fixed to the window, so no scrolling panel cuts it off. With
 * `onlyIfCut`, it shows only when the element's text does not fit.
 */
export function useTip(text: string, onlyIfCut = false) {
  const id = useId();
  const [at, setAt] = useState<Point | null>(null);
  const show = ({ currentTarget }: { currentTarget: Element }): void => {
    const cut = currentTarget.querySelector(".cut") ?? currentTarget;
    if (onlyIfCut && cut.scrollWidth <= cut.clientWidth) return;
    setAt(below(currentTarget.getBoundingClientRect()));
  };
  const hide = (): void => {
    setAt(null);
  };
  return {
    handlers: {
      // Cut text is whole in the accessible name already.
      "aria-describedby": onlyIfCut ? undefined : id,
      onMouseEnter: show,
      onFocus: show,
      onMouseLeave: hide,
      onBlur: hide,
      onKeyDown: ({ key }: { key: string }) => {
        if (key === "Escape") hide();
      },
    },
    // A description must be there before focus, but whole text need not be there twice.
    tip:
      onlyIfCut && at === null ? null : (
        <span
          id={id}
          role="tooltip"
          className="tip-text"
          hidden={at === null}
          style={at ?? undefined}
        >
          {text}
        </span>
      ),
  };
}

interface CutCellProps {
  readonly full: string;
  readonly children: ReactNode;
}

/** A table cell whose text may be cut off, whole on hover and on focus of its link. */
export function CutCell({ full, children }: CutCellProps) {
  const { handlers, tip } = useTip(full, true);
  return (
    <td className="text" {...handlers}>
      {children}
      {tip}
    </td>
  );
}

/** A short explanation that shows at once on hover and on keyboard focus. */
export function Tip({ text, className = "", children }: TipProps) {
  const { handlers, tip } = useTip(text);
  return (
    <span className={`tip ${className}`} tabIndex={0} {...handlers}>
      {children}
      {tip}
    </span>
  );
}

/** A small "?" that explains the thing before it. */
export const Help = ({ text }: { readonly text: string }) => (
  <Tip text={text} className="help">
    <span aria-hidden="true">?</span>
    <span className="sr-only">What is this?</span>
  </Tip>
);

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
