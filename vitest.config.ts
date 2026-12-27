import { defineConfig } from "vitest/config";

export default defineConfig({
  // Each database test file holds a whole Postgres in memory, so only a few run at once.
  test: { maxWorkers: 3, include: ["tests/**/*.test.ts"], hookTimeout: 60_000, testTimeout: 20_000 },
});
