import { modelInfo } from "./pricing.js";
import type { Session } from "./sessions.js";
import { contextTokens } from "./tokens.js";

export const HIGH_CONTEXT_SHARE = 0.75;
export const REPEATED_FAILURES = 3;
export const LONG_SESSION_MS = 4 * 3_600_000;

interface RepeatedFailure {
  readonly kind: "repeated-failure";
  readonly tool: string;
  readonly failures: number;
}

export type WasteSignal =
  | {
      readonly kind: "high-context";
      readonly peakShare: number;
      readonly calls: number;
    }
  | RepeatedFailure
  | { readonly kind: "long-session"; readonly activeMs: number };

/** Models with an unknown context window are left out. */
function highContext(session: Session): WasteSignal[] {
  const high = session.calls
    .map(
      (call) =>
        contextTokens(call.tokens) /
        (modelInfo(call.model)?.contextWindow ?? Infinity),
    )
    .filter((share) => share > HIGH_CONTEXT_SHARE);
  if (high.length === 0) return [];
  const peakShare = high.reduce((peak, share) => Math.max(peak, share), 0);
  return [{ kind: "high-context", peakShare, calls: high.length }];
}

/** A run ends when that same tool succeeds, even if other tools ran in between. */
function repeatedFailures(session: Session): WasteSignal[] {
  const runs: RepeatedFailure[] = [];
  for (const { tool, streak } of session.errors) {
    if (tool === null || streak < REPEATED_FAILURES) continue;
    const run: RepeatedFailure = {
      kind: "repeated-failure",
      tool,
      failures: streak,
    };
    const open = runs.findLastIndex((other) => other.tool === tool);
    if (streak > REPEATED_FAILURES && open !== -1) runs[open] = run;
    else runs.push(run);
  }
  return runs;
}

export function wasteSignals(session: Session): WasteSignal[] {
  const long: WasteSignal[] =
    session.activeMs > LONG_SESSION_MS
      ? [{ kind: "long-session", activeMs: session.activeMs }]
      : [];
  return [...highContext(session), ...repeatedFailures(session), ...long];
}
