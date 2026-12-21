import type { SummaryData } from "@tracedeck/core";
import type { Loadable } from "../api.js";
import { WeekBars } from "../charts/WeekBars.js";
import { API_PRICES, times, usd } from "../format.js";
import { Empty, Help, Loaded, Section } from "../ui.js";

function Week({ week }: Pick<SummaryData, "week">) {
  const { thisWeekUsd, averageDayUsd, daysUsd, today } = week;
  if (thisWeekUsd === 0 && averageDayUsd === null)
    return <Empty>No usage this week.</Empty>;
  return (
    <>
      <WeekBars values={daysUsd} today={today} average={averageDayUsd} />
      <p className="note">
        {usd(thisWeekUsd)} since Monday at API prices <Help text={API_PRICES} />
        .{" "}
        {averageDayUsd === null
          ? "The usual pace shows after one full week."
          : `Dashed line: a usual day, ${usd(averageDayUsd)}.`}
      </p>
    </>
  );
}

interface WeekPanelProps {
  readonly state: Loadable<SummaryData>;
}

export function WeekPanel({ state }: WeekPanelProps) {
  const pace = state.data?.week.pace ?? null;
  return (
    <Section
      title="This week"
      note={pace === null ? undefined : `≈ ${times(pace)} usual pace`}
    >
      <Loaded state={state} what="this week" rows={4}>
        {({ week }) => <Week week={week} />}
      </Loaded>
    </Section>
  );
}
