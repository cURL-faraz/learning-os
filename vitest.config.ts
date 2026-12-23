import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["{src,tests,lint}/**/*.test.{ts,tsx}"],
    environment: "node",
    unstubEnvs: true,
    restoreMocks: true,
    // The first test to load Better Auth and start PGlite takes about 7 s on a cold CI runner.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Better Auth loads next/headers itself; inlining lets tests supply the request.
    server: { deps: { inline: [/better-auth/] } },
  },
});
