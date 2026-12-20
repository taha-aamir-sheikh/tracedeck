import type { SessionList } from "@tracedeck/server";
import { useApi } from "../api.js";
import { count, dateTime, duration, usd } from "../format.js";
import { useNames } from "../names.js";
import { Link } from "../router.js";
import { Empty, Loaded } from "../ui.js";

/** A short summary until the step-by-step replay is built. */
export function SessionPage({ id }: { readonly id: string }) {
  const names = useNames();
  const state = useApi<SessionList>("/api/sessions?days=3650");
  return (
    <>
      <p className="back">
        <Link to="/sessions">All sessions</Link>
      </p>
      <Loaded state={state} what="this session">
        {({ sessions }) => {
          const session = sessions.find((known) => known.id === id);
          if (!session) return <Empty>This session is not in the logs.</Empty>;
          const { title, project } = session;
          const facts = [
            ["Project", names.project(project)],
            ["Started", dateTime(session.startedAt)],
            ["Duration", duration(session.activeMs)],
            ["Prompts", count(session.prompts.length)],
            ["Tool calls", count(session.toolCalls)],
            ["Errors", count(session.errors.length)],
            ["Value", usd(session.valueUsd)],
          ] as const;
          return (
            <>
              <h1 className="session-title">
                {title === null
                  ? "Session without a prompt"
                  : names.text(title, project)}
              </h1>
              <dl className="facts">
                {facts.map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <Empty>The step-by-step replay is not built yet.</Empty>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
