/** Hostile texts for tests. Each one would do something if a page or a terminal took it as code. */

const CALL = "window.__attacked=1";

export const MARKUP: readonly string[] = [
  `<script>${CALL}</script>`,
  `"><img src=x onerror=${CALL}>`,
  `'><svg onload=${CALL}>`,
  `<a href="javascript:${CALL}">open</a>`,
  `javascript:${CALL}`,
  `&lt;script&gt;${CALL}&lt;/script&gt;`,
  `</title></textarea></style><script>${CALL}</script>`,
  `<iframe srcdoc="<script>parent.__attacked=1</script>"></iframe>`,
  `<style>*{display:none}</style><base href="https://evil.example/">`,
  "${" + CALL + "} {{" + CALL + "}} <%= " + CALL + " %>",
  `[open](javascript:${CALL}) ![x](https://evil.example/pixel)`,
  "__proto__",
  "constructor",
];

export const CONTROLS: readonly string[] = [
  "\x1b[31mred\x1b[0m",
  "\x1b]8;;https://evil.example\x07click\x1b]8;;\x07",
  "\x1b]0;new title\x07",
  "\x1b]52;c;ZXZpbA==\x07",
  "\x1b[2J\x1b[1;1Hmoved",
  "\x9b2Jold\x9d0;title\x9c",
  "over\rwritten\b\b\b\x7f",
  "nul\0bell\x07",
];

/** Each hides or reorders text. */
export const MISLEADING: readonly string[] = [
  "photo\u202Egpj.exe",
  "a\u2066b\u2069c",
  "in\u200Bvisible",
  "pay\u2060pal",
  `tag${String.fromCodePoint(0xe0041, 0xe0042)}ged`,
  "joi\u200Dned",
];
