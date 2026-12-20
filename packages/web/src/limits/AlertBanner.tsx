import { Link } from "../router.js";
import type { Alert } from "./alerts.js";

/** Always in the page, because screen readers only announce changes inside a known region. */
export const AlertBanner = ({
  alerts,
}: {
  readonly alerts: readonly Alert[];
}) => (
  <div role="status" className="alerts">
    {alerts.map(({ key, text }) => (
      <p key={key}>
        <strong>Alert</strong>
        <span>{text}</span>
        <Link to="/limits">Change alerts</Link>
      </p>
    ))}
  </div>
);
