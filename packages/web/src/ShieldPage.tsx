import type { SummaryData } from "@tracedeck/core";
import type { Filter, Loadable } from "./api.js";
import { count } from "./format.js";
import { RANGE_NAMES } from "./overview/ValuePanel.js";
import { Empty, Loaded, TablePanel } from "./ui.js";

interface ShieldPageProps {
  readonly summary: Loadable<SummaryData>;
  readonly filter: Filter;
}

export const ShieldPage = ({ summary, filter }: ShieldPageProps) => (
  <>
    <div className="title-row">
      <h1>Secret Shield</h1>
      <p className="status-line">{RANGE_NAMES[filter.range]}</p>
    </div>
    <p className="note">
      Passwords, keys and tokens in your logs are replaced before they reach
      this page. Repeats are counted each time. This catches common formats, not
      every possible secret.
    </p>
    <Loaded state={summary} what="the hidden secrets">
      {({ secrets }) =>
        secrets.length === 0 ? (
          <Empty>No secrets found in this period.</Empty>
        ) : (
          <TablePanel label="Hidden secrets by type">
            <thead>
              <tr>
                <th>Type</th>
                <th className="number">Times hidden</th>
              </tr>
            </thead>
            <tbody>
              {secrets.map(({ type, count: hidden }) => (
                <tr key={type}>
                  <td>{type.replaceAll("-", " ")}</td>
                  <td className="number">{count(hidden)}</td>
                </tr>
              ))}
            </tbody>
          </TablePanel>
        )
      }
    </Loaded>
  </>
);
