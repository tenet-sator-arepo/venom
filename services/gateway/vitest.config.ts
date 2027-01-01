import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    maxWorkers: 6,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    expect: { poll: { timeout: 15_000 } },
  },
});
