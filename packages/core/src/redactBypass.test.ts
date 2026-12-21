import { describe, expect, test } from "vitest";
import { randomText } from "./fixtures.js";
import { findSecrets, redact, redactDeep, redactLines } from "./redact.js";

// Built from parts, because secret scanners would report whole fake keys.
const TOKEN = `ghp_${randomText(36)}`;
const AWS = `AKIA${randomText(16).toUpperCase()}`;
const PASSWORD = "hV7kQz2mXw9Lp4Rt";
const LONG = randomText(128);
const cut = (text: string, at: number, gap: string): string =>
  text.slice(0, at) + gap + text.slice(at);

const DISGUISED = {
  "link-encoded token": `token%3D${TOKEN}`,
  "link-encoded AWS key": `key%3D${AWS}`,
  "link-encoded password": `password%3D${PASSWORD}`,
  "link-encoded JSON": `password%22%3A%22${PASSWORD}%22`,
  "link-encoded header": `Authorization%3A%20Bearer%20${LONG}`,
  "escaped equals sign": `password\\u003d${PASSWORD}`,
  "JSON inside JSON inside JSON": `{\\\\\\"password\\\\\\":\\\\\\"${PASSWORD}\\\\\\"}`,
  "HTML quotes": `password=&quot;${PASSWORD}&quot;`,
  "full-width equals sign": `password＝${PASSWORD}`,
  "YAML block": `password: >-\n  ${PASSWORD}`,
  "value on the next line": `password:\n  ${PASSWORD}`,
  "invisible character inside": cut(TOKEN, 12, "\u200B"),
  "invisible character in an AWS key": cut(AWS, 8, "\u2060"),
  "text direction change in front": `\u202E${TOKEN}`,
  "colour inside a token": cut(TOKEN, 10, "\x1b[0m"),
  "coloured name": `\x1b[31mpassword\x1b[0m=${PASSWORD}`,
  "letters of another alphabet around": `я${TOKEN}я`,
  "emoji around": `🔑${TOKEN}🔑`,
  "split over two lines": cut(TOKEN, 15, "\n"),
  "split with a backslash": cut(TOKEN, 15, "\\\n"),
  "split AWS key": cut(AWS, 10, "\r\n"),
  "joined strings": `"${cut(TOKEN, 15, '" + "')}"`,
  "dots after it": `Using ${TOKEN}... done`,
  "called an example": `sk-ant-api03-${LONG.slice(0, 60)}-example`,
  "XML element": `<password>${PASSWORD}</password>`,
  "curl login": `curl -s -u admin:${PASSWORD} https://x.example`,
  "mysql password": `mysql -uroot -p${PASSWORD} shop`,
  "sshpass password": `sshpass -p ${PASSWORD} ssh host`,
  "commands after an escaped line break": `cd x\\ncurl -u admin:${PASSWORD} https://x.example\\nsshpass -p ${PASSWORD} ssh host`,
  "cookie header": `Cookie: theme=dark; sid=${PASSWORD}`,
  "set-cookie header": `Set-Cookie: sid=${PASSWORD}; Path=/`,
  "slash in a connection password": `postgres://u:${cut(PASSWORD, 4, "/")}@db/x`,
  "signed link": `https://x.example/?se=1&sig=${PASSWORD}%3D`,
  "part of a file path": `/work/DB_PASSWORD=${LONG.slice(0, 24)}/notes.ts`,
  "inside the value of another name": `token="run with DB_PASSWORD=${PASSWORD} now"`,
  "after a quote that never ends": `token=" DB_PASSWORD=${PASSWORD} DB_PASSWORD="`,
  "told in a sentence": `the password is ${PASSWORD}`,
  "PuTTY key": `Private-Lines: 2\n${LONG.slice(0, 64)}\n${LONG.slice(0, 30)}\nPrivate-MAC: 1`,
  "key after a mention of its marker": `-----BEGIN PRIVATE KEY----- is a marker ${"word ".repeat(120)}\n-----BEGIN PRIVATE KEY-----\n${LONG.slice(0, 64)}\n${LONG.slice(0, 64)}`,
  "GitLab token": `glpat-${LONG.slice(0, 20)}`,
  "Hugging Face token": `hf_${LONG.slice(0, 34)}`,
  "SendGrid key": `SG.${LONG.slice(0, 22)}.${LONG.slice(0, 43)}`,
  "Telegram bot token": `123456789:AA${LONG.slice(0, 33)}`,
};

/** Puts a disguised secret back together, so that a trick cannot hide a leak from the test. */
const bare = (text: string): string =>
  text
    .replace(/\x1b\[\d*m/g, "")
    .replace(/[\u200B\u2060\u202E\r\n\\"+/ ]/g, "");

describe("a disguised secret is still hidden", () => {
  test.each(Object.entries(DISGUISED))("%s", (_name, text) => {
    const safe = redact(text);
    expect(safe).toContain("[hidden:");
    for (const secret of [TOKEN, AWS, PASSWORD, LONG.slice(0, 20)])
      expect(bare(safe)).not.toContain(secret);
    expect(findSecrets(text)).not.toHaveLength(0);
  });

  test("as the name of a field", () => {
    expect(redactDeep({ [TOKEN]: 1 })).toEqual({ "[hidden:github-token]": 1 });
  });

  test("and lines stay lines when a split one is hidden", () => {
    const lines = ["before", TOKEN.slice(0, 15), TOKEN.slice(15), "after"];
    const safe = redactLines(lines);
    expect(safe).toHaveLength(4);
    expect(safe[0]).toBe("before");
    expect(safe[3]).toBe("after");
    expect(safe.join("")).not.toContain(TOKEN.slice(15));
  });
});

describe("text that only resembles a secret stays readable", () => {
  test.each([
    "open http://localhost:3000/@vite/client now",
    "http://localhost:5173/@fs/C:/x",
    "docker run -u 1000:1000 image",
    "curl -u https://x.example",
    "The password is required here",
    "Cookie: a small file",
    "mysql -p shop",
    "token%3Dabc",
    "token: src/auth/tokens2024.test.ts",
    "password=./config/prod-1.json",
    "-----BEGIN PRIVATE KEY----- is how a key starts",
    "use glpat-your-token-here",
  ])("%s", (text) => {
    expect(redact(text)).toBe(text);
  });
});
