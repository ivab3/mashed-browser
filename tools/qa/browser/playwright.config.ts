import { defineConfig } from "@playwright/test";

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
      use: {
        browserName: "firefox",
        // Hosted Windows workers have no physical GPU. Allow Firefox to use software WebGL.
        launchOptions: process.platform === "win32" && process.env.GITHUB_ACTIONS === "true"
          ? { firefoxUserPrefs: { "webgl.force-enabled": true } }
          : {},
      },
    },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
