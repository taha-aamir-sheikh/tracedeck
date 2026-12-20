import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; require-trusted-types-for 'script'",
  // Keeps other sites from loading, opening or measuring anything here.
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
} as const;

export const newToken = (): string => randomBytes(32).toString("hex");

export function sameToken(given: string | null, token: string): boolean {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Browsers send a site's cookies to all of its ports, so each port needs its own name. */
export const cookieName = (port: number): string => `tracedeck_${port}`;

export function hasValidCookie(
  request: IncomingMessage,
  port: number,
  token: string,
): boolean {
  const start = `${cookieName(port)}=`;
  return (request.headers.cookie ?? "")
    .split(/;\s*/)
    .some(
      (cookie) =>
        cookie.startsWith(start) &&
        sameToken(cookie.slice(start.length), token),
    );
}

/** A page cannot read this from another origin, so only our own page can send it back. */
export const CSRF_HEADER = "x-tracedeck-csrf";

/** Browsers send the origin with every write, so a write without one is not from our page. */
export const isOwnWrite = (
  { headers }: IncomingMessage,
  csrfToken: string,
): boolean =>
  headers.origin !== undefined &&
  sameToken(headers[CSRF_HEADER]?.toString() ?? null, csrfToken);

/**
 * Stops other websites, including ones that point their own name at 127.0.0.1. Only the
 * page that a sign-in link opens may come from elsewhere, because the link is in a file.
 */
export function isFromThisServer(
  { headers }: IncomingMessage,
  port: number,
  isSigningIn: boolean,
): boolean {
  const { host, origin } = headers;
  const known = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  // Pages on other ports of this computer count as the same site, so cookies do not stop them.
  const site = headers["sec-fetch-site"];
  const isOwn =
    site === undefined ||
    site === "same-origin" ||
    site === "none" ||
    (isSigningIn && headers["sec-fetch-dest"] === "document");
  return (
    known && isOwn && (origin === undefined || origin === `http://${host}`)
  );
}
