import { count } from "../format.js";
import { Link } from "../router.js";

interface NavProps {
  readonly path: string;
  /** Only matters on small screens, where the navigation is a menu. */
  readonly open: boolean;
  /** How many secrets need attention, so test values and dismissed ones do not count. */
  readonly secrets: number | null;
  readonly onFollow: () => void;
}

export function Nav({ path, open, secrets, onFollow }: NavProps) {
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
              {to === "/shield" && secrets !== null && (
                <span className="count">
                  {count(secrets)}
                  <span className="sr-only"> need attention</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <p className="promise">
        <span>100% local ·</span> <span>read-only ·</span>{" "}
        <span>secrets hidden</span>
      </p>
    </nav>
  );
}
