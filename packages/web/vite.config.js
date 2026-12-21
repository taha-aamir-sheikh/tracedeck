import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const { version } = JSON.parse(
  readFileSync(new URL("../cli/package.json", import.meta.url), "utf8"),
);

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  define: {
    "import.meta.env.VERSION": JSON.stringify(version),
    "import.meta.env.DEMO": "false",
  },
  build: {
    outDir: "../server/dist/web",
    emptyOutDir: true,
    // The server's security policy blocks data: links, so every file stays a file.
    assetsInlineLimit: 0,
    modulePreload: false,
    rollupOptions: {
      output: {
        // Nothing is cached, so names need no hash.
        entryFileNames: "app.js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
