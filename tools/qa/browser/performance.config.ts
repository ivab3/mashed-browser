import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "performance.bench.ts",
  outputDir: "../../../test-results/performance",
  workers: 1,
  timeout: 150_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    channel: "chrome",
    headless: false,
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    actionTimeout: 15_000,
  },
});
