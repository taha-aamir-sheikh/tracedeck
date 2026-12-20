/** Runs a task. Tasks that are not `urgent` first wait for the last urgent one to end. */
export type Queue = <T>(urgent: boolean, task: () => Promise<T>) => Promise<T>;

/**
 * A page asks for everything at once, and long calculations would hold up the first screen
 * of a replay. So that one goes first.
 */
export function urgentFirst(): Queue {
  let urgentTask = Promise.resolve();
  return async (urgent, task) => {
    if (!urgent) await urgentTask;
    const running = task();
    if (urgent)
      urgentTask = running.then(
        () => undefined,
        () => undefined,
      );
    return running;
  };
}
