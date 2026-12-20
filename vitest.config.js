import { configDefaults, defineConfig } from "vitest/config";

const SPEED = "**/*.speed.test.ts";

export default defineConfig({
  test: {
    setupFiles: ["packages/server/src/testing/setup.ts"],
    projects: [
      {
        extends: true,
        test: { name: "tests", exclude: [...configDefaults.exclude, SPEED] },
      },
      {
        extends: true,
        // After all others, because tests that run at the same time slow it down.
        test: { name: "speed", include: [SPEED], sequence: { groupOrder: 1 } },
      },
    ],
  },
});
