import { useState } from "react";
import { Link } from "../router.js";
import type { Alert } from "./alerts.js";

const STORAGE_KEY = "tracedeck:dismissed-alerts";
const REMEMBERED = 10;

const dismissedKeys = (): string[] =>
  (localStorage.getItem(STORAGE_KEY) ?? "").split("\n");

/**
 * Always in the page, because screen readers only announce changes inside a known region. A key
 * stays the same for one window or week, so a dismissed alert is back only for a new one.
 */
export function AlertBanner({ alerts }: { readonly alerts: readonly Alert[] }) {
  const [dismissed, setDismissed] = useState(dismissedKeys);
  const dismiss = (key: string): void => {
    const keys = [key, ...dismissed].slice(0, REMEMBERED);
    localStorage.setItem(STORAGE_KEY, keys.join("\n"));
    setDismissed(keys);
  };
  return (
    <div role="status" className="alerts">
      {alerts
        .filter(({ key }) => !dismissed.includes(key))
        .map(({ key, text }) => (
          <p key={key}>
            <strong>Alert</strong>
            <span>{text}</span>
            <Link to="/limits">Change alerts</Link>
            <button
              type="button"
              onClick={() => {
                dismiss(key);
              }}
            >
              Dismiss
            </button>
          </p>
        ))}
    </div>
  );
}
