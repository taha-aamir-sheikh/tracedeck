import dgram from "node:dgram";
import net from "node:net";

const shared = globalThis as { networkAttempts?: string[] };

/**
 * Addresses that code tried to reach outside this computer, even if it hid the error.
 * Global, because Vitest loads this file once for the setup and again for a test.
 */
const attempts = (shared.networkAttempts ??= []);

const isLoopback = (host: string): boolean =>
  /^(?:localhost|127(?:\.\d{1,3}){3}|::1|::ffff:127(?:\.\d{1,3}){3})$/i.test(
    host,
  );

/** Reads the host from any form of `Socket.connect` arguments. No host means localhost. */
function hostOf(args: readonly unknown[]): string {
  const [first, second] = args;
  if (Array.isArray(first)) return hostOf(first);
  if (typeof first === "object" && first !== null) {
    return "host" in first && typeof first.host === "string"
      ? first.host
      : "localhost";
  }
  return typeof second === "string" ? second : "localhost";
}

function check(host: string): void {
  if (isLoopback(host)) return;
  attempts.push(host);
  throw new Error(`Tests must not open a connection to ${host}`);
}

function wrap(target: object, method: string, read: typeof hostOf): void {
  const original = Reflect.get(target, method) as (
    ...args: unknown[]
  ) => unknown;
  Reflect.set(target, method, function (this: unknown, ...args: unknown[]) {
    check(read(args));
    return original.apply(this, args);
  });
}

/** Blocks and records every TCP and UDP connection that leaves this computer. */
export function blockNetwork(): void {
  wrap(net.Socket.prototype, "connect", hostOf);
  wrap(dgram.Socket.prototype, "connect", hostOf);
  // The address comes after the message and up to three numbers, before a callback.
  wrap(
    dgram.Socket.prototype,
    "send",
    (args) =>
      args.slice(1).find((arg) => typeof arg === "string") ?? "localhost",
  );
}

/** Gives the attempts so far and forgets them. */
export const takeAttempts = (): string[] => attempts.splice(0);
