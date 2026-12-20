import type { PlanLimits } from "@tracedeck/core";
import type { Alerts } from "@tracedeck/server";
import { useEffect } from "react";
import { clock, percent, times } from "../format.js";

export interface Alert {
  /** Stays the same for one window or week, so nobody is notified twice. */
  readonly key: string;
  readonly text: string;
}

const STORAGE_KEY = "tracedeck:notified";
const REMEMBERED = 10;

export function activeAlerts(limits: PlanLimits, settings: Alerts): Alert[] {
  const { fiveHour, openWindow, week } = limits;
  const alerts: Alert[] = [];
  if (settings.limitOn && openWindow && fiveHour.usualUsd !== null) {
    const share = openWindow.usedUsd / fiveHour.usualUsd;
    if (share * 100 >= settings.limitPercent)
      alerts.push({
        key: `limit ${openWindow.end}`,
        text: `This 5-hour window is at ≈ ${percent(share)} of your usual limit. It resets at ${clock(openWindow.end)}.`,
      });
  }
  // Early on Monday a single reply would already look like many times the usual pace.
  const isEnough = week.usedUsd >= (week.averageDayUsd ?? Infinity);
  if (
    settings.paceOn &&
    isEnough &&
    week.pace !== null &&
    week.pace >= settings.paceMultiple
  )
    alerts.push({
      key: `pace ${week.start ?? ""}`,
      text: `This week you use ≈ ${times(week.pace)} as much as usual by now.`,
    });
  return alerts;
}

export const canNotify = (): boolean =>
  "Notification" in globalThis && Notification.permission === "granted";

/** Shows each new alert once as a browser notification, also with several pages open. */
export function useNotifications(
  alerts: readonly Alert[],
  isOn: boolean,
): void {
  useEffect(() => {
    if (!isOn || !canNotify()) return;
    const known = (localStorage.getItem(STORAGE_KEY) ?? "").split("\n");
    const fresh = alerts.filter(({ key }) => !known.includes(key));
    if (fresh.length === 0) return;
    localStorage.setItem(
      STORAGE_KEY,
      [...fresh.map(({ key }) => key), ...known]
        .slice(0, REMEMBERED)
        .join("\n"),
    );
    for (const { key, text } of fresh)
      new Notification("TraceDeck", { body: text, tag: key });
  }, [alerts, isOn]);
}
