import { MAX_PATH, shorten } from "./excerpt.js";
import { usageOf, type Usage } from "./pricing.js";
import { COVERAGE, iso, type ReportQuery } from "./reportQuery.js";
import type { Session } from "./sessions.js";
import type { Tokens } from "./tokens.js";
import { wasteSignals, type WasteSignal } from "./waste.js";

export interface SessionData {
  readonly id: string;
  readonly project: string;
  readonly repoRoot: string | null;
  readonly cwd: string | null;
  readonly startedAt: string;
  readonly endedAt: string;
  /** Active time in the chosen period, like every other number here. */
  readonly activeMs: number;
  readonly totalActiveMs: number;
  /** Whether the session began before the chosen period. */
  readonly partial: boolean;
  readonly models: readonly string[];
  readonly prompts: readonly { readonly at: string; readonly words: number }[];
  readonly toolCalls: number;
  readonly filesTouched: readonly string[];
  readonly errors: readonly {
    readonly at: string;
    readonly tool: string | null;
  }[];
  readonly tokens: Tokens;
  readonly peakContextTokens: number;
  readonly valueUsd: number;
  /** Replies by a model with no known price, which count as $0. */
  readonly unpricedCalls: number;
  readonly waste: readonly WasteSignal[];
}

export interface SessionsData {
  readonly coverage: string;
  readonly plan: string | null;
  /** Newest first. */
  readonly sessions: readonly SessionData[];
}

const priced = ({ valueUsd, unpricedCalls }: Usage) => ({
  valueUsd,
  unpricedCalls,
});

export const sessionData = (session: Session): SessionData => ({
  id: session.id,
  project: session.project,
  repoRoot: session.repoRoot,
  cwd: session.cwd,
  startedAt: iso(session.startedAt),
  endedAt: iso(session.endedAt),
  activeMs: session.activeMs,
  totalActiveMs: session.totalActiveMs,
  partial: session.partial,
  models: session.models,
  prompts: session.prompts.map(({ at, words }) => ({ at: iso(at), words })),
  toolCalls: session.toolCalls,
  filesTouched: session.filesTouched.map((file) =>
    file.length > MAX_PATH ? shorten(file, MAX_PATH) : file,
  ),
  errors: session.errors.map(({ at, tool }) => ({ at: iso(at), tool })),
  tokens: session.tokens,
  peakContextTokens: session.peakContextTokens,
  ...priced(usageOf(session.calls)),
  waste: wasteSignals(session),
});

export const sessionsData = ({ plan, recent }: ReportQuery): SessionsData => ({
  coverage: COVERAGE,
  plan,
  sessions: [...recent]
    .sort((a, b) => b.startedAt - a.startedAt)
    .map(sessionData),
});
