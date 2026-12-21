import { expect, test } from "vitest";
import { budget } from "./fixtures.js";
import { maskNames } from "./mask.js";

const { project, text } = maskNames([
  { project: "storefront", folder: "C:\\Users\\robin\\work\\storefront" },
  { project: "acme/my-api", folder: "/home/robin/acme/my-api" },
  { project: "c++ (old)", folder: null },
]);

test("gives each project a letter, in order of name", () => {
  expect(project("acme/my-api")).toBe("Project A");
  expect(project("storefront")).toBe("Project C");
  expect(project("just-started")).toBe("Project ?");
});

test("continues after Z", () => {
  const places = Array.from({ length: 28 }, (_place, index) => ({
    project: `p${String(index).padStart(2, "0")}`,
    folder: null,
  }));
  const { project: label } = maskNames(places);
  expect([label("p25"), label("p26"), label("p27")]).toEqual([
    "Project Z",
    "Project AA",
    "Project AB",
  ]);
});

test.each([
  ["Fix Storefront's cart", "Fix Project C's cart"],
  ["why is my api slow, myapi?", "why is Project A slow, Project A?"],
  ["new StorefrontPage()", "new Project CPage()"],
  ["c++ (old) is gone", "Project B is gone"],
  ["ask robin or Robin-dev", "ask [user] or [user]-dev"],
  ["ask ro\u200Bbin", "ask [user]"],
  ["store[U+200B]front", "Project C"],
  ["robins stay", "robins stay"],
  ["edit src/cart.ts", "edit src/cart.ts"],
  ["run /compact, then a/b", "run /compact, then a/b"],
  ["x\\nacme\\tmy-api", "x\\n[folder]\\tProject A"],
])("masks names in %j", (from, to) => {
  expect(text(from, "storefront")).toBe(to);
});

test.each([
  ["C:\\Users\\robin\\work\\storefront\\src\\a.ts", "…/Project C/src/a.ts"],
  ["C:\\\\Users\\\\robin\\\\work\\\\storefront", "…/Project C"],
  ["/c/Users/robin/work/storefront/a.ts:12", "…/Project C/a.ts:12"],
  ["/home/robin/acme/my-api/src/my-api.ts", "…/Project A/src/Project A.ts"],
  ["/home/robin/acme/my-api-old/b.ts", "…/b.ts"],
  ["in …/storefront/cart.ts now", "in …/cart.ts now"],
  ["in …/secret-client/cart.ts", "in …/cart.ts"],
  ["/home/robin/notes/todo.md", "…/todo.md"],
  ["C:\\Users\\robin", "…"],
  ["/home/kim", "…"],
  ["~/notes/robin", "…/[user]"],
  ["/etc/nginx/nginx.conf", "…/nginx.conf"],
  ["see https://github.com/robin/my-api now", "see [link] now"],
  ["-home-robin-acme-my-api", "-home-[user]-[folder]-Project A"],
  ["cut /home/robin/acme/my-a...", "cut …"],
])("masks the path %j", (from, to) => {
  expect(text(from, "storefront")).toBe(to);
});

test("finds a user name with a space", () => {
  const folder = "C:\\Users\\Kim Roe\\Documents\\GitHub\\shop";
  const masked = maskNames([{ project: "shop", folder }]);
  const mask = (from: string): string => masked.text(from, "shop");
  expect(mask(`${folder}\\a.ts by Kim`)).toBe("…/Project A/a.ts by [user]");
  expect(mask("C:\\Users\\Kim Roe\\x\\b.ts")).toBe("…/b.ts");
  expect(mask("kimroe99@example.com")).toBe("[user]99@example.com");
});

test("hides a user name with a space that no project folder tells", () => {
  for (const home of [
    "C:\\Users\\Ann Lee",
    "/c/Users/Ann Lee",
    "D:/Users/Ann Lee",
  ])
    expect(text(`open ${home}/tools/run.ts`, "storefront")).toBe(
      "open …/run.ts",
    );
});

test("stays fast on long text", () => {
  const started = performance.now();
  for (const piece of ["/", "a/", "\\", "/home/robin ", "robi", "x:", "-"])
    text(piece.repeat(20_000 / piece.length), "storefront");
  expect(performance.now() - started).toBeLessThan(budget(1000));
});

test("hides all text of a project it does not know yet", () => {
  expect(text("secret plans for zebra", "zebra")).toBe("Hidden");
});
