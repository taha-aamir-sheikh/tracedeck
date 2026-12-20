import { expect, test } from "vitest";
import { maskNames } from "./names.js";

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
  ["Open C:\\Users\\robin\\work\\storefront\\a.ts now", "Open [path] now"],
  ["read ./src/a/b.ts and ~/notes", "read [path] and [path]"],
  ["edit cart.ts for robin", "edit [path] for [folder]"],
  ["storefronts and upstorefront stay", "storefronts and upstorefront stay"],
  ["c++ (old) is gone", "Project B is gone"],
])("masks %j", (from, to) => {
  expect(text(from, "storefront")).toBe(to);
});

test("hides all text of a project it does not know yet", () => {
  expect(text("secret plans for zebra", "zebra")).toBe("Hidden");
});
