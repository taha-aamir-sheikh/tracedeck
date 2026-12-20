import { readFile } from "node:fs/promises";
import { writePrivateFile } from "./privateFile.js";

const PLANS = ["pro", "max", "ultra", "api"] as const;
export type Plan = (typeof PLANS)[number];

const DEFAULT_PLAN: Plan = "pro";

const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

function parsePlan(text: string): Plan | null {
  try {
    const config: unknown = JSON.parse(text);
    if (typeof config !== "object" || config === null || !("plan" in config))
      return null;
    return PLANS.find((plan) => plan === config.plan) ?? null;
  } catch {
    return null;
  }
}

/** Reads the plan. Creates the file on first use, but never changes one that exists. */
export async function loadPlan(
  path: string,
  warn: (message: string) => void,
): Promise<Plan> {
  let plan: Plan | null = null;
  try {
    plan = parsePlan(await readFile(path, "utf8"));
  } catch (error) {
    if (isMissing(error)) {
      const content = `${JSON.stringify({ plan: DEFAULT_PLAN }, null, 2)}\n`;
      await writePrivateFile(path, content).catch(() => {
        warn(`Could not create ${path}.`);
      });
      return DEFAULT_PLAN;
    }
  }
  if (plan) return plan;
  warn(
    `${path} must set "plan" to ${PLANS.join(", ")}. Using "${DEFAULT_PLAN}".`,
  );
  return DEFAULT_PLAN;
}
