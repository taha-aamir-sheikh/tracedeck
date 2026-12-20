import type { SummaryData } from "@tracedeck/core";
import { count } from "../format.js";
import { Link } from "../router.js";

interface NavProps {
  readonly path: string;
  /** Only matters on small screens, where the navigation is a menu. */
  readonly open: boolean;
  readonly secrets: SummaryData["secrets"] | null;
  readonly onFollow: () => void;
}

export function Nav({ path, open, secrets, onFollow }: NavProps) {
  const hidden = secrets?.reduce((total, secret) => total + secret.count, 0);
  const items = [
    ["/", "Overview", path === "/"],
    ["/sessions", "Sessions and replay", path.startsWith("/sessions")],
    ["/limits", "Plan and limits", path === "/limits"],
    ["/shield", "Secret Shield", path === "/shield"],
  ] as const;
  return (
    <nav id="nav" className={open ? "nav open" : "nav"} aria-label="Pages">
      <ul>
        {items.map(([to, name, current]) => (
          <li key={to}>
            <Link to={to} current={current} onFollow={onFollow}>
              <span>{name}</span>
              {to === "/shield" && hidden !== undefined && (
                <span className="count">
                  {count(hidden)}
                  <span className="sr-only"> hidden</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <p className="promise">100% local · read-only · secrets hidden</p>
    </nav>
  );
}
