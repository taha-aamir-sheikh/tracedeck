import type { LearnedLimit, PlanLimits, SummaryData } from "@tracedeck/core";
import type { ConfigReply } from "@tracedeck/server";
import { useState } from "react";
import { RANGE_NAMES, type Loadable, type Range } from "../api.js";
import { WindowBars } from "../charts/WindowBars.js";
import type { Settings } from "../config.js";
import { API_PRICES, count, times, usd } from "../format.js";
import { useNames } from "../names.js";
import { Empty, Help, Loaded, Loading, Section } from "../ui.js";
import { AlertSettings } from "./AlertSettings.js";

const PLANS = [
  ["pro", "Pro"],
  ["max", "Max"],
  ["ultra", "Ultra"],
  ["api", "API"],
] as const;

type Plan = (typeof PLANS)[number][0];

export const planName = (plan: string): string =>
  PLANS.find(([id]) => id === plan)?.[1] ?? plan;

const priceOf = (config: ConfigReply, plan: Plan): string => {
  const price = config.planPrices[plan];
  return price === undefined ? "Pay per use" : `$${price} a month`;
};

interface PlanChoiceProps {
  readonly config: ConfigReply;
  readonly save: Settings["save"];
}

/**
 * The plan as one line with a Change button. Changing takes Change, a choice and Save, so
 * one stray click cannot change it. Without a plan, the choice is open.
 */
export function PlanChoice({ config, save }: PlanChoiceProps) {
  const [isChanging, setChanging] = useState(false);
  const [picked, setPicked] = useState<Plan | null>(config.plan);
  const current = PLANS.find(([plan]) => plan === config.plan);
  if (current && !isChanging)
    return (
      <p className="plan-line">
        Plan: <strong>{current[1]}</strong>
        <span className="note"> · {priceOf(config, current[0])} · </span>
        <button
          type="button"
          onClick={() => {
            setPicked(current[0]);
            setChanging(true);
          }}
        >
          Change
        </button>
      </p>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (picked === null) return;
        save({ ...config, plan: picked });
        setChanging(false);
      }}
    >
      <fieldset className="plans">
        <legend className={current ? "sr-only" : "plan-question"}>
          Which plan are you on?
        </legend>
        {PLANS.map(([plan, name]) => (
          <label key={plan}>
            <input
              type="radio"
              name="plan"
              checked={picked === plan}
              onChange={() => {
                setPicked(plan);
              }}
            />
            <span>{name}</span>
            <span className="note">{priceOf(config, plan)}</span>
          </label>
        ))}
      </fieldset>
      <div className="plan-actions">
        <button
          type="submit"
          className="primary"
          disabled={picked === null || picked === config.plan}
        >
          Save
        </button>
        {current && (
          <button
            type="button"
            onClick={() => {
              setChanging(false);
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** API keys have no 5-hour limit, so hits in the logs suggest a subscription. Never changes it. */
const isApiMismatch = (
  plan: string | null,
  limits: PlanLimits | null,
): boolean => plan === "api" && (limits?.fiveHour.hits ?? 0) > 0;

interface MultipleProps {
  readonly summary: SummaryData;
  readonly range: Range;
  readonly project: string | null;
}

/** The same multiple as on the overview, so a new plan shows its effect at once. */
function Multiple({ summary, range, project }: MultipleProps) {
  const names = useNames();
  // The rest of the page is about all projects, so a chosen one is named.
  const scope =
    RANGE_NAMES[range] +
    (project === null ? "" : `, ${names.project(project)} only`);
  return (
    <p className="multiple">
      {summary.planMultiple === null
        ? `${usd(summary.totals.usage.valueUsd)} at API prices, ${scope}`
        : `≈ ${times(summary.planMultiple)} value at API prices, ${scope}`}{" "}
      <Help text={API_PRICES} />
    </p>
  );
}

interface LimitProps {
  readonly name: string;
  readonly limit: LearnedLimit;
}

function Limit({ name, limit }: LimitProps) {
  const { usualUsd, lowUsd, highUsd, hits } = limit;
  return (
    <div>
      <dt>
        {name} <Help text={API_PRICES} />
      </dt>
      {usualUsd === null || lowUsd === null || highUsd === null ? (
        <dd>Not enough data yet</dd>
      ) : (
        <>
          <dd className="accent">{usd(usualUsd)}</dd>
          <dd className="limit-source">
            median of {hits} {hits === 1 ? "hit" : "hits"}
            {hits > 1 && `, from ${usd(lowUsd)} to ${usd(highUsd)}`}
          </dd>
        </>
      )}
    </div>
  );
}

function History({ limits }: { readonly limits: PlanLimits }) {
  const { windows, since, now, fiveHour } = limits;
  if (windows.length === 0) return <Empty>No usage in the last 14 days.</Empty>;
  return (
    <>
      <WindowBars
        windows={windows}
        since={since}
        now={now}
        usualUsd={fiveHour.usualUsd}
      />
      <p className="chart-legend">
        <span className="window-key">one 5-hour window</span>
        <span className="reached-key">limit reached</span>
        {fiveHour.usualUsd !== null && (
          <span className="usual-key">
            usual limit {usd(fiveHour.usualUsd)}
          </span>
        )}
      </p>
    </>
  );
}

function historyNote({ windows }: PlanLimits): string {
  const reached = windows.filter(({ limitReached }) => limitReached).length;
  return `Last 14 days · ${count(windows.length)} windows · ${count(reached)} reached the limit`;
}

interface LimitsPageProps {
  readonly limits: Loadable<PlanLimits>;
  readonly summary: Loadable<SummaryData>;
  readonly range: Range;
  readonly project: string | null;
  readonly settings: Settings;
}

export function LimitsPage(props: LimitsPageProps) {
  const { limits, summary, range, project, settings } = props;
  const { config, failedToLoad, failedToSave, save } = settings;
  return (
    <>
      <div className="title-row">
        <h1>Plan and limits</h1>
        <p className="status-line">All projects on this PC</p>
      </div>
      <Section
        title="Your plan"
        note="Claude Code does not log it, so choose it here"
      >
        {config && <PlanChoice config={config} save={save} />}
        {isApiMismatch(config?.plan ?? null, limits.data) && (
          <p className="note mismatch">
            Your logs show 5-hour limits being reached, which API keys do not
            have. If you use Claude Code with Pro, Max or Ultra, change the plan
            here.
          </p>
        )}
        {!config && failedToLoad && (
          <Empty>Could not load your settings.</Empty>
        )}
        {!config && !failedToLoad && <Loading what="your plan" rows={2} />}
        {summary.data && (
          <Multiple summary={summary.data} range={range} project={project} />
        )}
        {failedToSave && (
          <p className="danger" role="alert">
            Could not save. Check that TraceDeck is still running and can write
            ~/.tracedeck/config.json.
          </p>
        )}
      </Section>
      <div className="panel hero limits">
        <Section
          title="5-hour windows"
          note={limits.data ? historyNote(limits.data) : undefined}
        >
          <Loaded state={limits} what="your windows" rows={6}>
            {(data) => <History limits={data} />}
          </Loaded>
        </Section>
        <Section title="Learned limits">
          <Loaded state={limits} what="your limits" rows={4}>
            {({ fiveHour, weekly }) => (
              <dl className="facts">
                <Limit name="Usual 5-hour limit" limit={fiveHour} />
                <Limit name="Usual weekly limit" limit={weekly} />
              </dl>
            )}
          </Loaded>
        </Section>
      </div>
      <div className="columns">
        <Section title="Alerts">
          {config ? (
            <AlertSettings
              alerts={config.alerts}
              save={(alerts) => {
                save({ ...config, alerts });
              }}
            />
          ) : (
            <Loading what="your alerts" />
          )}
        </Section>
        <Section title="How exact is this?">
          <div className="about">
            <p>
              Claude’s limits are shared with Claude on the web and your other
              devices, and Anthropic does not publish them as numbers.
            </p>
            <p>
              These are estimates from this PC’s Claude Code logs, in what the
              same tokens would cost on the API. A limit counts as learned once
              the logs show that you hit it.
            </p>
            <p>Your exact usage is in Claude, under Settings &gt; Usage.</p>
          </div>
        </Section>
      </div>
    </>
  );
}
