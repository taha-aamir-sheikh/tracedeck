import { expect, test } from "vitest";
import { budget, SECRETS } from "./fixtures.js";
import { titleOf } from "./title.js";

test.each([
  ["Fix the cart. Then add a test.", "Fix the cart."],
  ["Why is it slow?\n\nIt takes 5 s.", "Why is it slow?"],
  ["Fix the cart\nand the menu", "Fix the cart and the menu"],
  ["Use node 22.1 here. Thanks", "Use node 22.1 here."],
  ["Try it, e.g. with a test. Thanks", "Try it, e.g. with a test."],
  [
    "Look at /home/robin/acme/storefront/src/cart.ts, please",
    "Look at …/src/cart.ts, please",
  ],
  [
    String.raw`Open C:\Users\Robin Doe\My Work\shop\src\cart.ts now`,
    "Open …/src/cart.ts now",
  ],
  ["Edit packages/web/src/cart.ts", "Edit …/src/cart.ts"],
  ["Read docs/PLAN.md", "Read docs/PLAN.md"],
  ["Say yes/no/maybe", "Say yes/no/maybe"],
  ["See https://example.com/a/b/c/d", "See https://example.com/a/b/c/d"],
  ["<b>Bold</b> move", "Bold move"],
  ["", ""],
])("the title of %j is %j", (prompt, title) => {
  expect(titleOf(prompt)).toBe(title);
});

test("a long sentence ends between words, within 90 characters", () => {
  const title = titleOf("wonderful words ".repeat(20));
  expect(title).toMatch(/ (?:wonderful|words)\.\.\.$/);
  expect(title.length).toBeGreaterThan(70);
  expect(title.length).toBeLessThanOrEqual(90);
});

test("secrets stay hidden and a very long prompt is fast", () => {
  for (const { text, secret } of SECRETS)
    expect(titleOf(text)).not.toContain(secret);
  const started = performance.now();
  titleOf("a/b.c".repeat(100_000));
  titleOf("C:\\a b".repeat(100_000));
  expect(performance.now() - started).toBeLessThan(budget(2000));
});
