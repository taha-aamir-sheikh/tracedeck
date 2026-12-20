import type { SummaryData } from "@tracedeck/core";
import type { Loadable } from "../api.js";
import { Timeline } from "../charts/Timeline.js";
import { clock, usd } from "../format.js";
import { Empty, Loaded, Section } from "../ui.js";
import { headline } from "./headline.js";

const fromHits = (hits: number): string =>
  `from ${hits} ${hits === 1 ? "hit" : "hits"}`;

function OpenWindow({ summary }: { readonly summary: SummaryData }) {
  const { fiveHourWindow: open, now, plan } = summary;
  if (!open)
    return (
      <Empty>No 5-hour window is open. The next prompt starts a new one.</Empty>
    );
  const { start, end, forecast } = open;
  const { usualLimitUsd, limitReachedAt } = forecast;
  const limitAt = limitReachedAt === null ? forecast.projectedLimitAt : null;
  const sentence = headline(open, plan);
  return (
    <>
      <p className="headline">{sentence}</p>
      <Timeline
        start={start}
        end={end}
        now={now}
        limitAt={limitAt}
        label={`Window from ${clock(start)} to ${clock(end)}, now ${clock(now)}. ${sentence}.`}
      />
      <dl className="facts">
        <div>
          <dt>Used so far</dt>
          <dd className="accent">{usd(forecast.usage.valueUsd)}</dd>
        </div>
        <div>
          <dt>Usual limit</dt>
          <dd>
            {usualLimitUsd === null ? "Not known yet" : usd(usualLimitUsd)}
            {usualLimitUsd !== null && <small>{fromHits(forecast.hits)}</small>}
          </dd>
        </div>
        <div>
          <dt>Burn rate</dt>
          <dd>
            {usd(forecast.burnUsdPerHour)}/h<small>last hour</small>
          </dd>
        </div>
      </dl>
    </>
  );
}

interface WindowPanelProps {
  readonly state: Loadable<SummaryData>;
}

export function WindowPanel({ state }: WindowPanelProps) {
  const open = state.data?.fiveHourWindow;
  const note = open ? `All projects · start ${open.source}` : undefined;
  return (
    <Section title="Current 5-hour window" note={note}>
      <Loaded state={state} what="the current window" rows={4}>
        {(summary) => <OpenWindow summary={summary} />}
      </Loaded>
    </Section>
  );
}
