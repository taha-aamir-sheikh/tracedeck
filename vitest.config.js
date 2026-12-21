import { configDefaults, defineConfig } from "vitest/config";

const SPEED = "**/*.speed.test.ts";

export default defineConfig({
  test: {
    setupFiles: ["packages/server/src/testing/setup.ts"],
    // Timeouts only catch a hang; budget() in the tests checks speed. Slow Windows
    // runners need several times the 5 s default to set up the large fixtures.
    testTimeout: 30_000,
    hookTimeout: 30_000,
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
