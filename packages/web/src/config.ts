import type { Config, ConfigReply, DismissReason } from "@tracedeck/server";
import { useState } from "react";
import { useApi } from "./api.js";

export interface Settings {
  /** Null until it has loaded. */
  readonly config: ConfigReply | null;
  readonly failedToLoad: boolean;
  readonly failedToSave: boolean;
  readonly save: (config: Config) => void;
}

async function putConfig(
  { plan, alerts }: Config,
  csrf: string,
): Promise<void> {
  const response = await fetch("/api/config", {
    method: "PUT",
    headers: { "X-TraceDeck-CSRF": csrf },
    body: JSON.stringify({ plan, alerts }),
  });
  if (!response.ok) throw new Error(`Saving gave ${response.status}`);
}

/** Dismisses a secret, or brings it back with a null reason. Never touches the logs. */
export async function putDismissal(
  id: string,
  reason: DismissReason | null,
  csrf: string,
): Promise<void> {
  const response = await fetch("/api/dismissals", {
    method: "PUT",
    headers: { "X-TraceDeck-CSRF": csrf },
    body: JSON.stringify({ id, reason }),
  });
  if (!response.ok) throw new Error(`Saving gave ${response.status}`);
}

/** The settings in TraceDeck's own config file. The server tells every page about a change. */
export function useSettings(): Settings {
  const { data, failed, reload } = useApi<ConfigReply>("/api/config");
  const [draft, setDraft] = useState<{
    readonly config: Config;
    readonly replaces: ConfigReply;
  } | null>(null);
  const [failedToSave, setFailedToSave] = useState(false);

  const save = (config: Config): void => {
    if (!data) return;
    setDraft({ config, replaces: data });
    setFailedToSave(false);
    putConfig(config, data.csrf).then(reload, () => {
      setDraft(null);
      setFailedToSave(true);
    });
  };
  // A choice shows at once, until the server gives the saved settings.
  const config =
    data && draft?.replaces === data ? { ...data, ...draft.config } : data;
  return { config, failedToLoad: failed, failedToSave, save };
}
