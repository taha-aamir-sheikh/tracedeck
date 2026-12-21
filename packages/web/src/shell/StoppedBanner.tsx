import { clock } from "../format.js";
import { useLive } from "../live.js";

/** Says that the server is gone, while the last numbers stay on screen, dimmed. */
export function StoppedBanner() {
  const { status, lostAt } = useLive();
  if (status !== "stopped") return null;
  return (
    <div className="stopped-banner" role="alert">
      <p>
        <strong>TraceDeck stopped.</strong> Run <code>tracedeck</code> in your
        terminal to start it again.
      </p>
      {lostAt !== null && (
        <p className="note">Showing data from {clock(lostAt)}</p>
      )}
    </div>
  );
}
