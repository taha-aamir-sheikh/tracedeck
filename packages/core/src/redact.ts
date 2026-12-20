/** A secret may start here: not inside a word, or just after a colour code or an escaped newline. */
const START = String.raw`(?:(?<![A-Za-z0-9])|(?<=\[[\d;]{0,12}m)|(?<=\\[nrt]))`;
/** Like START, but not after "-" or "_" either, so one long run of text is scanned only once. */
const TOKEN_START = String.raw`(?:(?<![\w-])|(?<=\[[\d;]{0,12}m)|(?<=\\[nrt]))`;

/** Secrets that can be recognized by their own shape. */
const SHAPES: readonly (readonly [type: string, pattern: RegExp])[] = [
  ["aws-key", /(?<![A-Z0-9])(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}(?![A-Z0-9])/g],
  [
    "github-token",
    new RegExp(
      `${START}(?:gh[pousr]_[A-Za-z0-9][\\w.-]{29,}|github_pat_[A-Za-z0-9]\\w{29,})`,
      "g",
    ),
  ],
  ["anthropic-key", /sk-ant-[\w-]{16,}/g],
  [
    "openai-key",
    new RegExp(
      `${START}sk-(?:(?:proj|svcacct|admin|None|or-v1)-[\\w-]{20,}|[A-Za-z0-9]{32,})`,
      "g",
    ),
  ],
  [
    "stripe-key",
    /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=]{24,}/g,
  ],
  [
    "slack-token",
    /xox[abceprs](?:\.xox[a-z])?-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,}|hooks\.slack\.com\/[a-z]+\/[\w/-]{20,}/g,
  ],
  ["npm-token", /npm_[A-Za-z0-9]{36,}/g],
  [
    "google-key",
    /AIza[\w-]{35,}|\bAQ\.[\w-]{30,}|GOCSPX-[\w-]{20,}|ya29\.[\w-]{20,}/g,
  ],
  [
    "jwt",
    new RegExp(
      `${TOKEN_START}eyJ[\\w-]{8,}\\.[\\w-]{8,}(?:\\.[\\w-]*){1,3}`,
      "g",
    ),
  ],
];

const PEM_MARKER =
  /-----(BEGIN|END) (?:[A-Z0-9]{1,20} ){0,3}PRIVATE KEY(?: BLOCK)?-----/g;
/** Tells a real key that was cut off from code that only mentions the marker. */
const PEM_BODY = /[A-Za-z0-9+/]{24}/;
const PEM_BODY_WITHIN = 400;

const URL_PASSWORD = /(:\/\/[^\s:/@"'`]{0,100}:)([^\s/"'`]{1,256})(?=@)/g;
const URL_TOKEN = /(:\/\/)([^\s:/@"'`]{20,256})(?=@)/g;
/** "Server=db;Password=abc;" holds a password however simple it looks. */
const CONNECTION_PASSWORD =
  /(; ?(?:password|pwd) ?= ?)([^;"'`\s()]+)|(\b(?:password|pwd)=)([^;"'`\s()]{1,256})(?=;\s?[A-Za-z][\w ]{0,30}=)/gi;

const AUTH_HEADER =
  /(authorization[\\"'`]{0,4}\s{0,4}[:=]\s{0,4}[\\"'`]{0,4}(?:(?:bearer|basic|token|digest|negotiate|apikey)\s{1,4})?)([^\s\\"'`,]{8,})/gi;
const BEARER = /(\bbearer\s{1,4})([\w.~+/=-]{16,})/gi;

/** A name, a separator and a value. A value without a closing quote runs to the next space. */
const pairAfter = (name: string, flags: string): RegExp =>
  new RegExp(
    String.raw`(${name}(?:[\\"'\x60]{0,4}\s{0,4}(?:=>|:=|[:=](?!=))\s{0,4}|(?<=--[\w-]{0,60})[ \t]{1,4}))(?:(\\{0,3}["'\x60])([^"'\x60\\\r\n]{6,4096})(?=\\{0,3}["'\x60])|(\\{0,3}["'\x60])?([^\s"'\x60\\,;]{6,}))`,
    flags,
  );
const SECRET_PAIRS: readonly RegExp[] = [
  pairAfter(
    String.raw`(?:token|secret|passw(?:or)?d|pwd|passphrase|credential|_auth|(?:api|access|private|sign(?:ing)?|encrypt(?:ion)?|auth|master|service|account|license|app|admin|shared|storage)[_-]?key)(?:s|value|hash|\d{1,3})?(?:[_-][\w-]{0,40})?`,
    "gi",
  ),
  // Only in capitals, as in an .env file, because code is full of harmless names like "key".
  pairAfter("(?<![A-Za-z0-9])(?<!PUBLIC_|PUBLISHABLE_|CACHE_)KEY", "g"),
];

const PLACEHOLDER =
  /^(?:[$%]?[<{([]|\$[A-Za-z_]|%\w+%|your)|(?:^|[-_ ])(?:your|example|placeholder|change[-_]?me|dummy|sample|redacted|insert|replace|fake|todo)(?:[-_ ]|$)|[-_]here$|x{6}|\*{3}|\.{3}|\[hidden:/i;
/** Code, versions, hashes with a label and file paths, which also follow names like "token". */
const NOT_A_VALUE =
  /^(?:[\w$.?!]+[([{]|[A-Za-z_$]+\d?(?:\??\.[A-Za-z_$]+\d?)+$|[~^v]?\d+\.\d+\.\d|sha\d+[-:]|https?:|(?:~|\.{1,2})[\\/]|.*[\\/][^\\/]*\.[a-z]{1,4}$)/i;

const isPlaceholder = (value: string): boolean => PLACEHOLDER.test(value);

/** Shannon entropy in bits per character. */
function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const character of text)
    counts.set(character, (counts.get(character) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values())
    bits -= (count / text.length) * Math.log2(count / text.length);
  return bits;
}

/** Whether a value that follows a name like "password" looks like a secret and not like code. */
function looksRandom(value: string): boolean {
  if (/\s/.test(value) || isPlaceholder(value) || NOT_A_VALUE.test(value))
    return false;
  const sample = value.slice(0, 256);
  if (!/[a-z]/i.test(sample)) return false;
  return /[\d@#$%^!]/.test(sample)
    ? entropy(sample) >= 2.5
    : sample.length >= 20 &&
        /[a-z]/.test(sample) &&
        /[A-Z]/.test(sample) &&
        entropy(sample) >= 4;
}

type OnFound = (type: string, secret: string) => void;

function hidePrivateKeys(
  text: string,
  keepsLines: boolean,
  onFound: OnFound,
): string {
  const hidden = (key: string): string => {
    onFound("private-key", key);
    return `[hidden:private-key]${keepsLines ? key.replace(/[^\n]+/g, "") : ""}`;
  };
  let result = "";
  let copied = 0;
  let opened: number | null = null;
  for (const marker of text.matchAll(PEM_MARKER)) {
    if (marker[1] === "BEGIN") {
      opened ??= marker.index;
    } else if (opened !== null) {
      const end = marker.index + marker[0].length;
      result += text.slice(copied, opened) + hidden(text.slice(opened, end));
      copied = end;
      opened = null;
    }
  }
  if (opened === null) return result + text.slice(copied);
  const cutOff = PEM_BODY.test(text.slice(opened, opened + PEM_BODY_WITHIN));
  return cutOff
    ? result + text.slice(copied, opened) + hidden(text.slice(opened))
    : result + text.slice(copied);
}

function hideSecrets(
  text: string,
  keepsLines: boolean,
  onFound: OnFound = () => undefined,
): string {
  const hide = (type: string, secret: string): string => {
    onFound(type, secret);
    return `[hidden:${type}]`;
  };
  let safe = hidePrivateKeys(text, keepsLines, onFound);
  for (const [type, pattern] of SHAPES) {
    safe = safe.replace(pattern, (match) =>
      type !== "aws-key" && isPlaceholder(match) ? match : hide(type, match),
    );
  }
  safe = safe
    .replace(URL_PASSWORD, (match, start: string, value: string) =>
      isPlaceholder(value) ? match : start + hide("url-password", value),
    )
    .replace(URL_TOKEN, (match, start: string, value: string) =>
      looksRandom(value) ? start + hide("url-password", value) : match,
    )
    .replace(
      CONNECTION_PASSWORD,
      (
        match,
        start: string | undefined,
        value: string | undefined,
        firstStart: string | undefined,
        firstValue: string | undefined,
      ) => {
        const password = value ?? firstValue ?? "";
        return isPlaceholder(password)
          ? match
          : (start ?? firstStart ?? "") + hide("connection-password", password);
      },
    )
    .replace(AUTH_HEADER, (match, start: string, value: string) =>
      (/[a-z]\s+$/i.test(start) && !isPlaceholder(value)) || looksRandom(value)
        ? start + hide("auth-header", value)
        : match,
    )
    .replace(BEARER, (match, start: string, value: string) =>
      looksRandom(value) ? start + hide("auth-header", value) : match,
    );
  for (const pattern of SECRET_PAIRS) {
    safe = safe.replace(
      pattern,
      (
        match,
        start: string,
        quote: string | undefined,
        quoted: string | undefined,
        openQuote: string | undefined,
        bare: string | undefined,
      ) => {
        const value = quoted ?? bare ?? "";
        return looksRandom(value)
          ? start + (quote ?? openQuote ?? "") + hide("secret", value)
          : match;
      },
    );
  }
  return safe;
}

/** Replaces every secret in a text with "[hidden:<type>]". */
export const redact = (text: string): string => hideSecrets(text, false);

/** Redacts lines that belong together and gives back equally many lines. */
export const redactLines = (lines: readonly string[]): string[] =>
  hideSecrets(lines.join("\n"), true).split("\n");

/** The secrets that `redact` hides in a text. Never let these leave this package. */
export function findSecrets(text: string): { type: string; secret: string }[] {
  const found: { type: string; secret: string }[] = [];
  hideSecrets(text, false, (type, secret) => found.push({ type, secret }));
  return found;
}

/** Redacts every string inside a JSON-like value. */
export function redactDeep(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, redactDeep(item)]),
  );
}
