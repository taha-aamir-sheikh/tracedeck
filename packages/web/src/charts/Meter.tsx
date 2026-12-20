import { percent } from "../format.js";

const WARNING_FROM = 0.75;
const DANGER_FROM = 0.9;

function levelOf(share: number): string {
  if (share >= DANGER_FROM) return "danger";
  return share >= WARNING_FROM ? "warning" : "normal";
}

interface MeterProps {
  readonly share: number;
  /** Colors the bar by how full it is. */
  readonly warns?: boolean;
}

/** A thin bar next to its percentage. The text carries the value, so the bar is decoration. */
export function Meter({ share, warns = false }: MeterProps) {
  const width = `${Math.min(Math.max(share, 0), 1) * 100}%`;
  return (
    <span className="meter">
      <svg aria-hidden="true" className={warns ? levelOf(share) : "normal"}>
        <rect className="track" width="100%" height="100%" rx="2" />
        <rect className="fill" width={width} height="100%" rx="2" />
      </svg>
      <span>{percent(share)}</span>
    </span>
  );
}
