import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { setupFiles: ["packages/server/src/testing/setup.ts"] },
});
