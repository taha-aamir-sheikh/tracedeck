// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { config, limits } from "../testing/data.js";
import { show } from "../testing/render.js";
import { AlertBanner } from "./AlertBanner.js";
import { activeAlerts, useNotifications, type Alert } from "./alerts.js";
import { AlertSettings } from "./AlertSettings.js";

const SETTINGS = config().alerts;
const used = (usedUsd: number) =>
  limits({ openWindow: { end: "2026-01-14T16:20:00.000Z", usedUsd } });

describe("activeAlerts", () => {
  test("warns from the chosen share of the usual 5-hour limit on", () => {
    expect(activeAlerts(used(31.9), SETTINGS)).toEqual([]);
    const [alert] = activeAlerts(used(32), SETTINGS);
    expect(alert?.key).toBe("limit 2026-01-14T16:20:00.000Z");
    expect(alert?.text).toMatch(/at ≈ 80% of your usual limit/);
    expect(
      activeAlerts(used(20), { ...SETTINGS, limitPercent: 50 }),
    ).toHaveLength(1);
    expect(activeAlerts(used(99), { ...SETTINGS, limitOn: false })).toEqual([]);
  });

  test("warns when the week is faster than the chosen multiple", () => {
    const paced = (pace: number | null, usedUsd = 58) =>
      limits({
        week: { start: "2026-01-12", usedUsd, averageDayUsd: 14, pace },
      });
    expect(activeAlerts(paced(1.9), SETTINGS)).toEqual([]);
    expect(activeAlerts(paced(2.3), SETTINGS)).toEqual([
      {
        key: "pace 2026-01-12",
        text: "This week you use ≈ 2.3× as much as usual by now.",
      },
    ]);
    expect(activeAlerts(paced(2.3), { ...SETTINGS, paceOn: false })).toEqual(
      [],
    );
    expect(activeAlerts(paced(null), SETTINGS)).toEqual([]);
    // Monday morning: many times the usual pace, but hardly any use yet.
    expect(activeAlerts(paced(9, 3), SETTINGS)).toEqual([]);
  });

  test("does not warn without a learned limit or an open window", () => {
    const none = { usualUsd: null, lowUsd: null, highUsd: null, hits: 0 };
    expect(activeAlerts(limits({ fiveHour: none }), SETTINGS)).toEqual([]);
    expect(activeAlerts(limits({ openWindow: null }), SETTINGS)).toEqual([]);
  });
});

// Newer Node versions have their own empty localStorage that hides the page's.
declare const jsdom: { readonly window: Window };

describe("browser notifications", () => {
  let shown: string[];
  let permission: NotificationPermission;
  const requestPermission = vi.fn(() => Promise.resolve(permission));

  beforeEach(() => {
    shown = [];
    permission = "granted";
    requestPermission.mockClear();
    vi.stubGlobal("localStorage", jsdom.window.localStorage);
    localStorage.clear();
    const Shown = vi.fn(function (_title: string, options: { body: string }) {
      shown.push(options.body);
    });
    Object.defineProperty(Shown, "permission", { get: () => permission });
    vi.stubGlobal("Notification", Object.assign(Shown, { requestPermission }));
  });

  const Notifier = (props: { alerts: readonly Alert[]; isOn: boolean }) => {
    useNotifications(props.alerts, props.isOn);
    return null;
  };

  test("show each alert once, and only when turned on and allowed", () => {
    const alerts = [{ key: "a", text: "First" }];
    show(<Notifier alerts={alerts} isOn={false} />);
    expect(shown).toEqual([]);
    show(<Notifier alerts={alerts} isOn />);
    show(<Notifier alerts={[...alerts, { key: "b", text: "Two" }]} isOn />);
    expect(shown).toEqual(["First", "Two"]);
    permission = "denied";
    show(<Notifier alerts={[{ key: "c", text: "Three" }]} isOn />);
    expect(shown).toEqual(["First", "Two"]);
  });

  test("permission is asked only when the user turns them on", async () => {
    const save = vi.fn();
    permission = "default";
    show(<AlertSettings alerts={SETTINGS} save={save} />);
    expect(requestPermission).not.toHaveBeenCalled();
    const box = screen.getByRole("checkbox", { name: /browser notif/ });
    fireEvent.click(box);
    await screen.findByText(/blocks notifications/);
    expect(save).not.toHaveBeenCalled();
    permission = "granted";
    fireEvent.click(box);
    await vi.waitFor(() => {
      expect(save).toHaveBeenCalledWith({ ...SETTINGS, notify: true });
    });
    expect(requestPermission).toHaveBeenCalledTimes(2);
  });

  test("a share and a multiple can be chosen, and keep a value from the file", () => {
    const save = vi.fn();
    show(
      <AlertSettings alerts={{ ...SETTINGS, limitPercent: 83 }} save={save} />,
    );
    const share = screen.getByRole<HTMLSelectElement>("combobox", {
      name: "Share of the usual limit",
    });
    expect(share.value).toBe("83");
    fireEvent.change(share, { target: { value: "90" } });
    expect(save).toHaveBeenCalledWith({ ...SETTINGS, limitPercent: 90 });
    fireEvent.change(screen.getByRole("combobox", { name: /usual pace/ }), {
      target: { value: "1.5" },
    });
    expect(save).toHaveBeenLastCalledWith({
      ...SETTINGS,
      limitPercent: 83,
      paceMultiple: 1.5,
    });
  });
});

describe("the alert banner", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", jsdom.window.localStorage);
    localStorage.clear();
  });

  test("can be dismissed until a new alert comes", () => {
    const window: Alert = { key: "limit 1", text: "Window is full." };
    const pace: Alert = { key: "pace 1", text: "Fast week." };
    const { unmount } = show(<AlertBanner alerts={[window, pace]} />);
    const [first] = screen.getAllByRole("button", { name: "Dismiss" });
    if (first) fireEvent.click(first);
    expect(screen.queryByText("Window is full.")).toBeNull();
    expect(screen.getByText("Fast week.")).toBeTruthy();
    unmount();
    const next: Alert = { key: "limit 2", text: "New window is full." };
    show(<AlertBanner alerts={[window, pace, next]} />);
    expect(screen.queryByText("Window is full.")).toBeNull();
    expect(screen.getByText("New window is full.")).toBeTruthy();
  });
});
