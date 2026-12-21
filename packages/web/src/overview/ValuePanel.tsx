import type { SummaryData } from "@tracedeck/core";
import { RANGE_NAMES, type Loadable, type Range } from "../api.js";
import { Sparkline } from "../charts/Sparkline.js";
import { API_PRICES, times, usd } from "../format.js";
import { planName } from "../limits/LimitsPage.js";
import { Empty, Help, Loaded, Section } from "../ui.js";

/** The plan is paid per month, so shorter periods are compared with their share of it. */
const PLAN_SHARES: Readonly<Record<Range, string>> = {
  today: " (vs 1 day of the plan)",
  "7": " (vs 7 days of the plan)",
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
      <p className="big-number">
        {usd(valueUsd)} <Help text={API_PRICES} />
      </p>
      {planMultiple !== null && planPriceUsd !== null && (
        <p className="multiple">
          You pay ${planPriceUsd}/month on {planName(plan ?? "")} · ≈{" "}
          {times(planMultiple)} value{PLAN_SHARES[range]}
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
    title={
      state.data?.plan === "api" ? "Estimated cost" : "Value at API prices"
    }
    note={RANGE_NAMES[range]}
  >
    <Loaded state={state} what="the value" rows={4}>
      {(summary) => <Value summary={summary} range={range} />}
    </Loaded>
  </Section>
);
