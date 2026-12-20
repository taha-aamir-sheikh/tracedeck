import type { Alerts } from "@tracedeck/server";
import { useState } from "react";
import { canNotify } from "./alerts.js";

const PERCENTS = [50, 60, 70, 80, 90, 100];
const MULTIPLES = [1.25, 1.5, 2, 3, 5];

interface ChoiceProps {
  readonly label: string;
  readonly value: number;
  readonly options: readonly number[];
  readonly unit: string;
  readonly disabled: boolean;
  readonly onChoose: (value: number) => void;
}

function Choice(props: ChoiceProps) {
  const { label, value, options, unit, disabled, onChoose } = props;
  // The config file can hold any number, so the current one is always in the list.
  const all = [...new Set([...options, value])].sort((a, b) => a - b);
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={({ target }) => {
        onChoose(Number(target.value));
      }}
    >
      {all.map((option) => (
        <option key={option} value={option}>
          {option}
          {unit}
        </option>
      ))}
    </select>
  );
}

interface SwitchProps {
  readonly label: string;
  readonly on: boolean;
  readonly onChange: (on: boolean) => void;
}

const Switch = ({ label, on, onChange }: SwitchProps) => (
  <label className="switch">
    <input
      type="checkbox"
      checked={on}
      onChange={({ target }) => {
        onChange(target.checked);
      }}
    />
    {label}
  </label>
);

interface AlertSettingsProps {
  readonly alerts: Alerts;
  readonly save: (alerts: Alerts) => void;
}

export function AlertSettings({ alerts, save }: AlertSettingsProps) {
  const [isBlocked, setIsBlocked] = useState(false);
  const change = (more: Partial<Alerts>): void => {
    save({ ...alerts, ...more });
  };
  /** The browser asks for permission only here, after the user turned this on. */
  const changeNotify = async (on: boolean): Promise<void> => {
    const isAllowed =
      !on ||
      ("Notification" in globalThis &&
        (await Notification.requestPermission()) === "granted");
    setIsBlocked(!isAllowed);
    if (isAllowed) change({ notify: on });
  };
  return (
    <ul className="rows alert-settings">
      <li>
        <Switch
          label="Warn when a 5-hour window reaches this much of my usual limit"
          on={alerts.limitOn}
          onChange={(limitOn) => {
            change({ limitOn });
          }}
        />
        <Choice
          label="Share of the usual limit"
          value={alerts.limitPercent}
          options={PERCENTS}
          unit="%"
          disabled={!alerts.limitOn}
          onChoose={(limitPercent) => {
            change({ limitPercent });
          }}
        />
      </li>
      <li>
        <Switch
          label="Warn when my week goes this many times as fast as usual"
          on={alerts.paceOn}
          onChange={(paceOn) => {
            change({ paceOn });
          }}
        />
        <Choice
          label="Times the usual pace"
          value={alerts.paceMultiple}
          options={MULTIPLES}
          unit="×"
          disabled={!alerts.paceOn}
          onChoose={(paceMultiple) => {
            change({ paceMultiple });
          }}
        />
      </li>
      <li>
        <Switch
          label="Also send browser notifications while TraceDeck is open"
          on={alerts.notify && canNotify()}
          onChange={(on) => void changeNotify(on)}
        />
        {isBlocked && (
          <p className="note" role="alert">
            Your browser blocks notifications for this page.
          </p>
        )}
      </li>
    </ul>
  );
}
