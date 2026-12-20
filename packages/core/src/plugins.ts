import type { Call } from "./summary.js";

export interface PluginUse {
  readonly name: string;
  readonly replies: number;
}

/** Plugins that the logs credit with at least one reply, most used first. */
export function pluginsUsed(calls: readonly Call[]): PluginUse[] {
  const replies = new Map<string, number>();
  for (const { plugin } of calls) {
    if (plugin !== null) replies.set(plugin, (replies.get(plugin) ?? 0) + 1);
  }
  return [...replies]
    .map(([name, count]) => ({ name, replies: count }))
    .sort((a, b) => b.replies - a.replies);
}
