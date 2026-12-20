import type { SummaryData } from "@tracedeck/core";
import type { Loadable } from "./api.js";
import { Empty, Loaded } from "./ui.js";

interface LimitsPageProps {
  readonly summary: Loadable<SummaryData>;
}

/** Only names the plan until the comparison with its limits is built. */
export const LimitsPage = ({ summary }: LimitsPageProps) => (
  <>
    <div className="title-row">
      <h1>Plan and limits</h1>
    </div>
    <Loaded state={summary} what="your plan">
      {({ plan, planPriceUsd }) => (
        <div>
          <p>
            Plan: <span className="chip">{plan}</span>
            {planPriceUsd !== null && ` $${planPriceUsd} a month`}
          </p>
          <p className="note">
            Claude Code does not log your plan. If this is wrong, set{" "}
            <code>&quot;plan&quot;</code> to pro, max, ultra or api in{" "}
            <code>~/.tracedeck/config.json</code> and start TraceDeck again.
          </p>
          <Empty>
            The comparison with your plan’s limits is not built yet.
          </Empty>
        </div>
      )}
    </Loaded>
  </>
);
