import { withoutInvisible } from "./unicode.js";

/** Just after a colour code, an escaped newline, or a character written as "%3D" or "\u003d". */
const AFTER_CODE = String.raw`(?:(?<=\[[\d;]{0,12}m)|(?<=\\[nrt])|(?<=%[\dA-Fa-f]{2})|(?<=\\u[\dA-Fa-f]{4}))`;
/** Longer than any secret. An endless run of text would overflow the regex engine's stack. */
const MAX = 8192;
/** A secret may start here: not inside a word. */
const START = String.raw`(?:(?<![A-Za-z0-9])|${AFTER_CODE})`;
/** Like START, but not after "-" or "_" either, so one long run of text is scanned only once. */
const TOKEN_START = String.raw`(?:(?<![\w-])|${AFTER_CODE})`;
const AWS_START = String.raw`(?:(?<![A-Z0-9])|${AFTER_CODE})`;

/**
 * Checks the start after the first letter, which gives the same result. With a letter in
 * front, the regex engines of older Node versions skip through text many times faster.
 */
const startingAt = (start: string, pattern: string): string =>
  `${pattern.charAt(0)}(?<=${start}${pattern.charAt(0)})${pattern.slice(1)}`;

/** Where terminals and programs split a long text: a line break, or two joined strings. */
const GAP = String.raw`(?:\\?\r?\n[ \t]{0,20}|["'\x60]\s{0,20}\+\s{0,20}["'\x60])?`;

/**
 * A secret that may be split. It needs as many characters as the real ones have, because
 * otherwise a short one would take in the text on the next line.
 */
const split = (
  start: string,
  names: readonly string[],
  character: string,
  count: number,
  end: string,
): string =>
  `(?:${names.map((name) => startingAt(start, Array.from(name).join(GAP))).join("|")})(?:${GAP}${character}){${count}}${end}`;

const SPLIT_SHAPES: readonly (readonly [type: string, pattern: RegExp])[] = (
  [
    [
      "aws-key",
      split(
        AWS_START,
        ["AKIA", "ASIA", "ABIA", "ACCA"],
        "[A-Z0-9]",
        16,
        "(?![A-Z0-9])",
      ),
    ],
    [
      "github-token",
      split(
        START,
        ["ghp_", "gho_", "ghu_", "ghs_", "ghr_"],
        "[A-Za-z0-9]",
        36,
        `[\\w.-]{0,${MAX}}`,
      ),
    ],
    ["github-token", split(START, ["github_pat_"], "\\w", 82, `\\w{0,${MAX}}`)],
    ["anthropic-key", split("", ["sk-ant-"], "[\\w-]", 80, `[\\w-]{0,${MAX}}`)],
    [
      "openai-key",
      split(
        START,
        ["sk-proj-", "sk-svcacct-"],
        "[\\w-]",
        74,
        `[\\w-]{0,${MAX}}`,
      ),
    ],
    [
      "openai-key",
      split(START, ["sk-"], "[A-Za-z0-9]", 48, `[A-Za-z0-9]{0,${MAX}}`),
    ],
    [
      "stripe-key",
      split(
        "",
        ["sk_live_", "sk_test_", "rk_live_", "rk_test_"],
        "[A-Za-z0-9]",
        24,
        `[A-Za-z0-9]{0,${MAX}}`,
      ),
    ],
    [
      "npm-token",
      split("", ["npm_"], "[A-Za-z0-9]", 36, `[A-Za-z0-9]{0,${MAX}}`),
    ],
    ["google-key", split("", ["AIza"], "[\\w-]", 35, `[\\w-]{0,${MAX}}`)],
    [
      "jwt",
      startingAt(
        TOKEN_START,
        `eyJ[\\w-]{8,300}\\.(?:${GAP}[\\w-]){8,3000}\\.(?:${GAP}[\\w-]){43}[\\w-]{0,${MAX}}`,
      ),
    ],
  ] as const
).map(([type, pattern]) => [type, new RegExp(pattern, "g")]);

/** Tokens of other services. One pattern each, which is far faster than one for all. */
const SERVICE_TOKENS = [
  `glpat-[\\w-]{20,200}`,
  `hf_[A-Za-z0-9]{30,200}`,
  `SG\\.[\\w-]{16,100}\\.[\\w-]{16,100}`,
  `pypi-[\\w-]{50,1000}`,
  `shp(?:at|ca|pa|ss)_[A-Fa-f0-9]{32,100}`,
  `hvs\\.[\\w-]{24,300}`,
  `do[opr]_v1_[a-f0-9]{64}`,
  `gsk_[A-Za-z0-9]{40,200}`,
  `xai-[A-Za-z0-9]{40,200}`,
  `sb_secret_[\\w-]{20,200}`,
  `dckr_pat_[\\w-]{20,200}`,
  `lin_api_[A-Za-z0-9]{30,200}`,
  `AGE-SECRET-KEY-1[A-Z0-9]{50,100}`,
  `discord(?:app)?\\.com\\/api\\/webhooks\\/\\d{10,30}\\/[\\w-]{40,200}`,
  // Telegram, after the number of the bot.
  `:AA(?<=\\d{8}:AA)[\\w-]{33}(?![\\w-])`,
].map(
  (pattern) =>
    [
      "service-token",
      new RegExp(
        pattern.startsWith(":") ? pattern : startingAt(START, pattern),
        "g",
      ),
    ] as const,
);

/** Secrets that can be recognized by their own shape. */
const SHAPES: readonly (readonly [type: string, pattern: RegExp])[] = [
  ...SPLIT_SHAPES,
  ...(
    [
      [
        "github-token",
        startingAt(START, `gh[pousr]_[A-Za-z0-9][\\w.-]{29,${MAX}}`),
      ],
      [
        "github-token",
        startingAt(START, `github_pat_[A-Za-z0-9]\\w{29,${MAX}}`),
      ],
      ["anthropic-key", `sk-ant-[\\w-]{16,${MAX}}`],
      [
        "openai-key",
        startingAt(
          START,
          `sk-(?:(?:proj|svcacct|admin|None|or-v1)-[\\w-]{20,${MAX}}|[A-Za-z0-9]{32,${MAX}})`,
        ),
      ],
      [
        "stripe-key",
        `(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,${MAX}}|whsec_[A-Za-z0-9+/=]{24,${MAX}}`,
      ],
      [
        "slack-token",
        `xox[abceprs](?:\\.xox[a-z])?-[A-Za-z0-9-]{10,${MAX}}|xapp-\\d-[A-Za-z0-9-]{10,${MAX}}|hooks\\.slack\\.com\\/[a-z]{1,20}\\/[\\w/-]{20,${MAX}}`,
      ],
      ["npm-token", `npm_[A-Za-z0-9]{36,${MAX}}`],
      [
        "google-key",
        `AIza[\\w-]{35,${MAX}}|\\bAQ\\.[\\w-]{30,${MAX}}|GOCSPX-[\\w-]{20,${MAX}}|ya29\\.[\\w-]{20,${MAX}}`,
      ],
      [
        "jwt",
        startingAt(
          TOKEN_START,
          `eyJ[\\w-]{8,${MAX}}\\.[\\w-]{8,${MAX}}(?:\\.[\\w-]{0,${MAX}}){1,3}`,
        ),
      ],
    ] as const
  ).map(([type, pattern]) => [type, new RegExp(pattern, "g")] as const),
  ...SERVICE_TOKENS,
];

const PEM_MARKER =
  /-----(BEGIN|END) (?:[A-Z0-9]{1,20} ){0,3}PRIVATE KEY(?: BLOCK)?-----/g;
/** Tells a real key that was cut off from code that only mentions the marker. */
const PEM_BODY = /[A-Za-z0-9+/]{24}/;
const PEM_BODY_WITHIN = 400;

/** Not a port with a path, as in "http://localhost:3000/@scope". */
const URL_PASSWORD =
  /(:\/\/[^\s:/@"'`]{0,100}:)(?!\d{1,5}\/)([^\s"'`]{1,256}?)(?=@[^\s@"'`]{0,256}(?:[\s"'`]|$))|(:\/\/[^\s:/@"'`]{0,100}:)([^\s/"'`]{1,256})(?=@)/g;
const URL_TOKEN = /(:\/\/)([^\s:/@"'`]{20,256})(?=@)/g;
/** "Server=db;Password=abc;" holds a password however simple it looks. */
const CONNECTION_PASSWORD =
  /(; ?(?:password|pwd) ?= ?)([^;"'`\s()]{1,256})|(\b(?:password|pwd)=)([^;"'`\s()]{1,256})(?=;\s?[A-Za-z][\w ]{0,30}=)/gi;

/** Quotes, spaces, "=" and ":" as they are, and as they look inside links, HTML and JSON. */
const QUOTE = String.raw`(?:[\\"'\x60]|%(?:25)?(?:2[27]|5[Cc])|&quot;|&#3[49];|\\u002[27])`;
const SPACE = String.raw`(?:\s|%(?:25)?20)`;
const EQUALS = String.raw`(?:=>|:=|[:=\uFF1A\uFF1D](?!=)|%(?:25)?3[ADad]|\\u003[ADad])`;

const AUTH_HEADER = new RegExp(
  String.raw`(authorization${QUOTE}{0,4}${SPACE}{0,4}${EQUALS}${SPACE}{0,4}${QUOTE}{0,4}(?:(?:bearer|basic|token|digest|negotiate|apikey)(?:${SPACE}|\+){1,4})?)([^\s\\"'\x60,]{8,${MAX}})`,
  "gi",
);
const BEARER = new RegExp(
  String.raw`((?:\b|(?<=%[\dA-F]{2}))bearer(?:${SPACE}|\+){1,4})([\w.~+/=-]{16,${MAX}})`,
  "gi",
);
/** "curl -u name:password" */
const LOGIN =
  /((?:\b|(?<=\\[nrt]))(?:curl|wget|http)\s[^\r\n]{0,300}?(?<=\s)(?:-u|--user|--password)[ =]{0,3}["'`]?[^\s:"'`]{0,100}:)(?!\/\/)([^\s"'`]{4,256})/g;
/** "mysql -ppassword" and "sshpass -p password" */
const DATABASE_LOGIN =
  /((?:\b|(?<=\\[nrt]))(?:mysql\w{0,10}|mariadb)\s[^\r\n]{0,300}?(?<=\s)-p["'`]?|(?:\b|(?<=\\[nrt]))sshpass\s{1,4}-p\s{0,4}["'`]?)([^\s"'`]{4,256})/g;
/** The session cookies of some website. */
const COOKIE =
  /(\bcookie["'`\\]{0,4}\s{0,4}:\s{0,4}["'`\\]{0,4})([\w.-]{1,100}=[^\r\n"'`\\]{8,4096})/gi;
/** "<password>value</password>" */
const XML_VALUE =
  /(<(?:\w{1,40}[:_-]?)?(?:password|passwd|secret|token|api[_-]?key)>\s{0,20})([^<\s]{6,4096})(?=\s{0,20}<)/gi;
/** The key itself in a file that PuTTY made. */
const PUTTY_KEY =
  /(Private-Lines: \d{1,3}\r?\n)((?:[A-Za-z0-9+/=]{4,64}(?:\r?\n|$)){1,200})/g;
/** "the password is ..." */
const TOLD_PASSWORD =
  /(\b(?:password|passwd|pwd|passphrase)\s{1,4}(?:is|was):?\s{1,4}["'`]?)([^\s"'`,;]{6,256})/gi;

/** A name, a separator and a value. A value without a closing quote runs to the next space. */
const pairAfter = (name: string, flags: string): RegExp =>
  new RegExp(
    String.raw`(${name}(?:${QUOTE}{0,4}${SPACE}{0,4}${EQUALS}(?:\s{0,4}[>|][+-]?\s{1,20})?${SPACE}{0,4}|(?<=--[\w-]{0,60})[ \t]{1,4}))(?:(\\{0,3}["'\x60])([^"'\x60\\\r\n]{6,4096})(?=\\{0,3}["'\x60])|(\\{0,3}["'\x60]|%(?:25)?2[27]|&quot;|&#3[49];|\\u002[27])?((?:(?!%(?:25)?2[267])[^\s"'\x60\\,;]){6,${MAX}}))`,
    flags,
  );
const SECRET_PAIRS: readonly RegExp[] = [
  pairAfter(
    String.raw`(?:token|secret|passw(?:or)?d|pwd|passphrase|credential|_auth|(?:api|access|private|sign(?:ing)?|encrypt(?:ion)?|auth|master|service|account|license|app|admin|shared|storage)[_-]?key)(?:s|value|hash|\d{1,3})?(?:[_-][\w-]{0,40})?`,
    "gi",
  ),
  // Only in capitals, as in an .env file, because code is full of harmless names like "key".
  pairAfter("(?<![A-Za-z0-9])(?<!PUBLIC_|PUBLISHABLE_|CACHE_)KEY", "g"),
  // Whoever has a signed link can open it.
  pairAfter("(?<=[?&]|%26|X-Amz-)sig(?:nature)?", "gi"),
];

const PLACEHOLDER =
  /^(?:[$%]?[<{([]|\$[A-Za-z_]|%\w+%|your)|(?:^|[-_ ])(?:your|example|placeholder|change[-_]?me|dummy|sample|redacted|insert|replace|fake|todo)(?:[-_ ]|$)|[-_]here$|x{6}|\*{3}|\.{3}|\[hidden:/i;
/** Code, versions and hashes with a label, which also follow names like "token". */
const NOT_A_VALUE =
  /^(?:[\w$.?!]+[([{]|[A-Za-z_$]+\d?(?:\??\.[A-Za-z_$]+\d?)+$|[~^v]?\d+\.\d+\.\d|sha\d+[-:]|https?:)/i;
const PATH = /^(?:(?:~|\.{1,2})[\\/]|.*[\\/][^\\/]*\.[a-z]{1,4}$)/i;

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
  if (PATH.test(value) && !hasRandomRun(value)) return false;
  const sample = value.slice(0, 256);
  if (!/[a-z]/i.test(sample)) return false;
  return /[\d@#$%^!]/.test(sample)
    ? entropy(sample) >= 2.5
    : sample.length >= 20 &&
        /[a-z]/.test(sample) &&
        /[A-Z]/.test(sample) &&
        entropy(sample) >= 4;
}

/** Tells "ghp_<a real token>..." from "ghp_your-token-here". */
const hasRandomRun = (token: string): boolean =>
  (token.slice(0, MAX).match(/[A-Za-z0-9]{20,}/g) ?? []).some(
    (run) => /\d/.test(run) && entropy(run.slice(0, 256)) >= 3.5,
  );

type OnFound = (type: string, secret: string) => void;

const hasKeyBody = (text: string, opened: number): boolean =>
  PEM_BODY.test(text.slice(opened, opened + PEM_BODY_WITHIN));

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
      // A mere mention of the marker must not hide that a real key begins later.
      if (opened === null || !hasKeyBody(text, opened)) opened = marker.index;
    } else if (opened !== null) {
      const end = marker.index + marker[0].length;
      result += text.slice(copied, opened) + hidden(text.slice(opened, end));
      copied = end;
      opened = null;
    }
  }
  if (opened === null) return result + text.slice(copied);
  return hasKeyBody(text, opened)
    ? result + text.slice(copied, opened) + hidden(text.slice(opened))
    : result + text.slice(copied);
}

function hideInPlain(
  text: string,
  keepsLines: boolean,
  onFound: OnFound,
): string {
  const hide = (type: string, secret: string): string => {
    onFound(type, secret);
    // A split secret takes in the line breaks inside it.
    const breaks = keepsLines ? secret.replace(/[^\n]+/g, "") : "";
    return `[hidden:${type}]${breaks}`;
  };
  let safe = hidePrivateKeys(text, keepsLines, onFound);
  for (const [type, pattern] of SHAPES) {
    safe = safe.replace(pattern, (match) =>
      type !== "aws-key" && isPlaceholder(match) && !hasRandomRun(match)
        ? match
        : hide(type, match),
    );
  }
  safe = safe
    .replace(
      URL_PASSWORD,
      (
        match,
        start: string | undefined,
        value: string | undefined,
        otherStart: string | undefined,
        otherValue: string | undefined,
      ) => {
        const password = value ?? otherValue ?? "";
        return isPlaceholder(password)
          ? match
          : (start ?? otherStart ?? "") + hide("url-password", password);
      },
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
      (/[a-z](?:\s|%20|\+)+$/i.test(start) && !isPlaceholder(value)) ||
      looksRandom(value)
        ? start + hide("auth-header", value)
        : match,
    )
    .replace(BEARER, (match, start: string, value: string) =>
      looksRandom(value) ? start + hide("auth-header", value) : match,
    )
    .replace(LOGIN, (match, start: string, value: string) =>
      isPlaceholder(value) || /^\d+$/.test(value)
        ? match
        : start + hide("auth-header", value),
    )
    .replace(DATABASE_LOGIN, (match, start: string, value: string) =>
      isPlaceholder(value) ? match : start + hide("connection-password", value),
    )
    .replace(COOKIE, (match, start: string, value: string) =>
      value.split(/;\s*/).some((one) => looksRandom(one.replace(/^[^=]*=/, "")))
        ? start + hide("auth-header", value)
        : match,
    )
    .replace(XML_VALUE, (match, start: string, value: string) =>
      looksRandom(value) ? start + hide("secret", value) : match,
    )
    .replace(
      PUTTY_KEY,
      (_match, start: string, value: string) =>
        start + hide("private-key", value),
    )
    .replace(TOLD_PASSWORD, (match, start: string, value: string) =>
      looksRandom(value) ? start + hide("secret", value) : match,
    );
  const hidePairs = (
    source: string,
    pattern: RegExp,
    isInner = false,
  ): string =>
    source.replace(
      pattern,
      (
        match,
        start: string,
        quote: string | undefined,
        quoted: string | undefined,
        openQuote: string | undefined,
        bare: string | undefined,
      ): string => {
        const value = quoted ?? bare ?? "";
        const before = start + (quote ?? openQuote ?? "");
        if (looksRandom(value)) return before + hide("secret", value);
        // Harmless quoted text can hold another pair: token="run with password=..."
        return isInner ? match : before + hidePairs(value, pattern, true);
      },
    );
  for (const pattern of SECRET_PAIRS) safe = hidePairs(safe, pattern);
  return safe;
}

const COLOR = new RegExp(String.raw`\x1b\[[\d;]{0,12}m`, "g");

function hideSecrets(
  text: string,
  keepsLines: boolean,
  onFound: OnFound = () => undefined,
): string {
  const search = (source: string) => {
    const found: [type: string, secret: string][] = [];
    try {
      const safe = hideInPlain(source, keepsLines, (...one) => found.push(one));
      return { safe, found };
    } catch {
      // The regex engine gives up on some extreme texts. Text that was not checked is not shown.
      return {
        safe: source.replace(/[^\n]+/g, "[hidden:unchecked-text]"),
        found,
      };
    }
  };
  let best = search(text);
  // Colours and invisible characters inside a secret break its shape, but not its use.
  const plain = withoutInvisible(text.replace(COLOR, ""));
  if (plain !== text) {
    const other = search(plain);
    if (other.found.length > best.found.length) best = other;
  }
  for (const one of best.found) onFound(...one);
  return best.safe;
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

/** Redacts every string inside a JSON-like value, also the names of its fields. */
export function redactDeep(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [redact(key), redactDeep(item)]),
  );
}
