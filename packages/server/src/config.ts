import { readFile } from "node:fs/promises";
import { writePrivateFile } from "./privateFile.js";

const PLANS = ["pro", "max", "ultra", "api"] as const;
export type Plan = (typeof PLANS)[number];

export interface Alerts {
  /** Warn when the 5-hour window reaches `limitPercent` of the usual limit. */
  readonly limitOn: boolean;
  readonly limitPercent: number;
  /** Warn when this week is `paceMultiple` times as fast as usual. */
  readonly paceOn: boolean;
  readonly paceMultiple: number;
  /** Also show alerts as browser notifications. */
  readonly notify: boolean;
}

export interface Config {
  /** Null until the user has chosen one. */
  readonly plan: Plan | null;
  readonly alerts: Alerts;
}

export const DEFAULT_CONFIG: Config = {
  plan: null,
  alerts: {
    limitOn: true,
    limitPercent: 80,
    paceOn: true,
    paceMultiple: 2,
    notify: false,
  },
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const hasExactly = (
  value: Record<string, unknown>,
  names: readonly string[],
): boolean =>
  Object.keys(value).length === names.length &&
  names.every((name) => Object.hasOwn(value, name));

const isWithin = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && value >= min && value <= max;

function parseAlerts(value: unknown): Alerts | null {
  if (!isRecord(value)) return null;
  if (!hasExactly(value, Object.keys(DEFAULT_CONFIG.alerts))) return null;
  const { limitOn, limitPercent, paceOn, paceMultiple, notify } = value;
  return typeof limitOn === "boolean" &&
    isWithin(limitPercent, 10, 100) &&
    typeof paceOn === "boolean" &&
    isWithin(paceMultiple, 1, 20) &&
    typeof notify === "boolean"
    ? { limitOn, limitPercent, paceOn, paceMultiple, notify }
    : null;
}

const parsePlan = (value: unknown): Plan | null =>
  PLANS.find((plan) => plan === value) ?? null;

/** Accepts a whole config and nothing else. Returns null for anything out of place. */
export function parseConfig(value: unknown): Config | null {
  if (!isRecord(value) || !hasExactly(value, ["plan", "alerts"])) return null;
  const plan = parsePlan(value["plan"]);
  const alerts = parseAlerts(value["alerts"]);
  const isPlanValid = plan !== null || value["plan"] === null;
  return isPlanValid && alerts ? { plan, alerts } : null;
}

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

export const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export const saveConfig = (path: string, config: Config): Promise<void> =>
  writePrivateFile(path, `${JSON.stringify(config, null, 2)}\n`);

/** Reads the config. Creates the file on first use, but never changes one that exists. */
export async function loadConfig(
  path: string,
  warn: (message: string) => void,
): Promise<Config> {
  let file: unknown;
  try {
    file = parseJson(await readFile(path, "utf8"));
  } catch (error) {
    if (isMissing(error)) {
      await saveConfig(path, DEFAULT_CONFIG).catch(() => {
        warn(`Could not create ${path}.`);
      });
      return DEFAULT_CONFIG;
    }
  }
  const found = isRecord(file) ? file : {};
  const plan = parsePlan(found["plan"]);
  const alerts = parseAlerts(found["alerts"]);
  if (!plan && found["plan"] !== null)
    warn(
      `${path} must set "plan" to ${PLANS.join(", ")}. Using none until you choose one.`,
    );
  // Files from before alerts existed have none, which is fine.
  if (!alerts && found["alerts"] !== undefined)
    warn(`The alerts in ${path} are not valid. Using the usual ones.`);
  return {
    plan,
    alerts: alerts ?? DEFAULT_CONFIG.alerts,
  };
}
