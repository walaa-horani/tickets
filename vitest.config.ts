import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./tests/db/global-setup.ts",
    include: ["tests/**/*.test.ts"],
    // Every query is a network round trip to Neon.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    maxWorkers: 4,
    // Tests share no rows they change, so they can overlap.
    sequence: { concurrent: true },
    maxConcurrency: 8,
  },
});
