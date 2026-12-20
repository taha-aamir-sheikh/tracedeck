import { createHash } from "node:crypto";
import { SECURITY_HEADERS } from "./guard.js";

const STYLE =
  "html{background:#0a0b0e;color:#ecedef;color-scheme:dark;font:14px/1.6 system-ui,sans-serif}body{box-sizing:border-box;display:grid;margin:0;min-height:100vh;padding:24px;place-content:center}main{max-width:44ch}h1{align-items:center;display:flex;font-size:18px;gap:10px;margin:0 0 12px}p{color:#9ba1ad;margin:0 0 8px}code{color:#ecedef;font:13px ui-monospace,monospace}";

const page = (head: string, text: string): string =>
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TraceDeck</title>
${head}<style>${STYLE}</style>
</head>
<body>
<main>
<h1><svg viewBox="0 0 16 16" width="22" height="22" fill="none" stroke="#ff6a3d" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 10h3l2.5-6 3 9 2-5H15"/></svg>TraceDeck</h1>
${text}
</main>
</body>
</html>
`;

/** The same rules as everywhere, but with the one style that these pages hold themselves. */
export const SIGN_IN_PAGE_CSP = SECURITY_HEADERS[
  "Content-Security-Policy"
].replace(
  "style-src 'self'",
  `style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`,
);

/** For everyone without a session, so it tells nothing that a stranger does not know. */
export const blockedPage = (openCommand: string): string =>
  page(
    "",
    `<p>This page needs the sign-in link from your terminal. Each link works once.</p>
<p>Run <code>${openCommand}</code> to get a new one.</p>`,
  );

/**
 * Opens the dashboard from a page of this server. After a redirect, browsers would hold
 * back the new strict cookie, because the link was opened from a file.
 */
export const SIGNED_IN_PAGE = page(
  '<meta http-equiv="refresh" content="0;url=/">\n',
  '<p>You are signed in. <a href="/">Open the dashboard</a></p>',
);
