import { describe, expect, test } from "vitest";
import { randomText, SECRETS } from "./fixtures.js";
import { redact, redactDeep } from "./redact.js";

const key = (type: string): string =>
  SECRETS.find((item) => item.type === type)?.secret ?? "";

describe("redact hides", () => {
  test.each(SECRETS)("$name", ({ text, secret, type }) => {
    const places = [
      text,
      `line one\n${text}\nline three`,
      `\u001b[32m${text}\u001b[0m`,
      JSON.stringify({ command: `first\n${text}` }),
      JSON.stringify(JSON.stringify({ command: text })),
    ];
    for (const place of places) {
      const safe = redact(place);
      expect(safe).not.toContain(secret);
      expect(safe).not.toContain(secret.slice(0, 30));
      expect(safe).toContain(`[hidden:${type}]`);
      expect(redact(safe)).toBe(safe);
    }
  });

  test.each([
    `API_KEY=${randomText(20)}`,
    `STRIPE_KEY='${randomText(20)}'`,
    `export SECRET_KEY_BASE=${randomText(64)}`,
    `aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCY${randomText(10)}`,
    `"clientSecret": "${randomText(30)}"`,
    `\\"refresh_token\\": \\"${randomText(30)}\\"`,
    `password: "Tr0ub4dor&3,x"`,
    `"secret": "${randomText(30)}\\n"`,
    `TOKEN='${randomText(30)}`,
    `passwordHash: "$2b$10$${randomText(40)}"`,
    "password=hunter2",
    `new Client("AQ.${randomText(50)}")`,
    `tool --api-key ${randomText(24)} --verbose`,
    `//registry.npmjs.org/:_authToken=${randomText(36)}`,
    `?page=1&access_token=${randomText(24)}`,
    `token = 'qWeRtYuIoPaSdFgHjKlZxCvB'`,
    `API_KEY=1b4e28ba-2fa1-11d2-883f-0016d3cca427`,
    `https://${randomText(40)}@git.example.com/x.git`,
  ])("the value in %s", (text) => {
    expect(redact(text)).toContain("[hidden:");
    expect(redact(text)).not.toMatch(
      /a7Kq9|qWeRt|1b4e28ba|Tr0ub4dor|,x|hunter2/,
    );
  });

  test("a private key that was cut off before its end", () => {
    const text = `key:\n-----BEGIN PRIVATE KEY-----\n${randomText(200)}`;
    expect(redact(text)).toBe("key:\n[hidden:private-key]");
  });

  test("every string inside a value, at any depth", () => {
    expect(
      redactDeep({ a: [{ b: key("npm-token") }], n: 1, x: null, y: true }),
    ).toEqual({ a: [{ b: "[hidden:npm-token]" }], n: 1, x: null, y: true });
  });
});

describe("redact leaves alone", () => {
  test.each([
    "integrity: sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg==",
    '"js-tokens": "^4.0.0 || ^5.0.0",',
    "'js-tokens@4.0.0':",
    "resolved https://registry.npmjs.org/js-tokens/-/js-tokens-4.0.0.tgz#19203fb59991df98e3a287050d4647cdeaf32499",
    "123e4567-e89b-12d3-a456-426614174000",
    "commit 5282d97b1c0f4e8a9d3b6c7e8f9a0b1c2d3e4f5a",
    'API_KEY="your-key-here"',
    "ANTHROPIC_API_KEY=sk-ant-your-api-key-here",
    "OPENAI_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "Authorization: Bearer <your-token-here>",
    "headers.authorization = `Bearer ${token2Value}`;",
    "const token = await getAccessToken2(request);",
    "const token = request.headers.token2;",
    "password: process.env.DB_PASSWORD,",
    "PASSWORD=${DB_PASSWORD_1}",
    'TOKEN="$GITHUB_TOKEN_2"',
    "function login(password: string, token?: string | undefined): void {",
    "if (token === undefined || password !== other.password1) return;",
    "max_tokens: 4096, input_tokens=123456789, tokenizer: 'cl100k_base'",
    "const ok = weighs_something_with_a_long_identifier_name_1;",
    '<li key="row-12345-abc">',
    "CACHE_KEY=node-modules-5282d97b1c0f",
    'class="sk-cube-grid-animation-1 task-list-item-with-a-long-name-2"',
    "http://localhost:4317/path user@example.com",
    'if (text.startsWith("-----BEGIN PRIVATE KEY-----")) return hide(text);',
    'tokenUrl: "https://login.example.com/oauth2/token",',
    "secret: ./config/secret2.json",
  ])("%s", (text) => {
    expect(redact(text)).toBe(text);
  });
});

describe("redact speed", () => {
  const MB = 1_000_000;
  const timed = (text: string): number => {
    const start = performance.now();
    redact(text);
    return performance.now() - start;
  };

  test("redacts 10 MB of mixed text quickly", () => {
    const lines = [
      "const total = items.reduce((sum, item) => sum + item.price, 0);",
      'integrity: "sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg"',
      "const token = await getAccessToken(request); // password: string",
      ...SECRETS.map(({ text }) => text),
    ];
    const block = `${lines.join("\n")}\n`;
    const ms = timed(block.repeat(Math.ceil((10 * MB) / block.length)));
    console.info(`Redacted 10 MB in ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(5000);
  });

  test.each([
    "a",
    "eyJaaaaaaaaaa",
    "eyJaaaaaaaaaa.",
    "eyJaaaaaaaaaa-",
    "token=",
    '"token":"',
    "--token-",
    "://a:",
    "://a@",
    "-----BEGIN PRIVATE KEY-----",
    "authorization: ",
    "[1;1;1;1m",
    " ",
    "\\",
    "a/b.",
    "password=x;",
    "password=",
    "password=x ",
    "token='",
    "sk-ant-\n",
    "ghp_a\n",
    "A\nK\nI\nA\n",
    'npm_a" + "',
    "eyJaaaaaaaaaa.\n",
    "eyJaaaaaaaaaa.a\n",
    "%3D%22",
    "password%3D",
    "password is ",
    "curl ",
    "curl -u a:",
    "Authorization%3A%20",
    "\u200bghp_",
    "&quot;",
  ])("stays fast on hostile text made of %j", (piece) => {
    const text = piece.repeat(MB / piece.length);
    // Busy CI machines need up to 2 seconds. A pattern that backtracks would need minutes.
    expect(timed(text)).toBeLessThan(4000);
  });
});
