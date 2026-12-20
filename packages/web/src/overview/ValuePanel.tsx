import type { SummaryData } from "@tracedeck/core";
import type { Loadable, Range } from "../api.js";
import { Sparkline } from "../charts/Sparkline.js";
import { times, usd } from "../format.js";
import { Empty, Loaded, Section } from "../ui.js";

export const RANGE_NAMES: Readonly<Record<Range, string>> = {
  today: "today",
  "7": "last 7 days",
  "30": "last 30 days",
};

/** The plan is paid per month, so shorter periods are compared with their share of it. */
const PLAN_SHARES: Readonly<Record<Range, string>> = {
  today: " for 1 day",
  "7": " for 7 days",
  "30": "",
};

interface ValueProps {
  readonly summary: SummaryData;
  readonly range: Range;
}

function Value({ summary, range }: ValueProps) {
  const { totals, planMultiple, planPriceUsd, plan, pricing } = summary;
  const { calls, valueUsd, unpricedCalls } = totals.usage;
  if (calls === 0) return <Empty>No usage in this period.</Empty>;
  const unpriced =
    unpricedCalls > 0
      ? `, without ${unpricedCalls} replies of unknown price`
      : "";
  return (
    <>
      <p className="big-number">{usd(valueUsd)}</p>
      {planMultiple !== null && planPriceUsd !== null && (
        <p className="multiple">
          ≈ {times(planMultiple)} your ${planPriceUsd}{" "}
          <span className="plan">{plan}</span> plan{PLAN_SHARES[range]}
        </p>
      )}
      <Sparkline
        values={summary.valueOverTime}
        label={`Value over time, ${RANGE_NAMES[range]}`}
        className="main"
      />
      <p className="note">
        Estimated from API list prices of {pricing.checkedOn}
        {unpriced}
      </p>
    </>
  );
}

interface ValuePanelProps {
  readonly state: Loadable<SummaryData>;
  readonly range: Range;
}

export const ValuePanel = ({ state, range }: ValuePanelProps) => (
  <Section
    title={state.data?.plan === "api" ? "API cost" : "API-equivalent value"}
    note={RANGE_NAMES[range]}
  >
    <Loaded state={state} what="the value" rows={4}>
      {(summary) => <Value summary={summary} range={range} />}
    </Loaded>
  </Section>
);
