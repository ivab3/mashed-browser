import { defineConfig } from "@playwright/test";

const hosted = process.env.GITHUB_ACTIONS === "true";

export default defineConfig({
  testDir: ".",
  outputDir: "../../../test-results/browser",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    viewport: { width: 1366, height: 768 },
    actionTimeout: 15_000,
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium", launchOptions: { args: ["--enable-unsafe-swiftshader"] } } },
    {
      name: "firefox",
      // On hosted Macs a full race/menu round trip can exceed a minute.
      // Keep the 15 s limits on each interaction and assertion.
      timeout: hosted && process.platform === "darwin" ? 120_000 : 60_000,
      use: {
        browserName: "firefox",
        // Hosted Windows workers have no physical GPU. Allow Firefox to use software WebGL.
        launchOptions: hosted && process.platform === "win32"
          ? { firefoxUserPrefs: { "webgl.force-enabled": true } }
          : {},
      },
    },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
