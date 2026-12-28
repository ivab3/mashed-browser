import { writeFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import type { BetaReport } from "../../../apps/web/src/beta-performance.js";
import { importLibrary, loadOfflineTrack, tracks } from "./library";
import { test } from "./production";

const cars = ["Wildfire", "Bahnstormer", "Shuriken", "Venom"];

for (const [track, checkpoints] of Object.entries(tracks)) {
  test(`offline ${track} at 1080p with four drivers and combat effects`, async ({ browser, page, site }, testInfo) => {
    await page.goto(site.url);
    await expect(page.locator("#offline-status")).toContainText("Game cached");
    await importLibrary(page, "folder", process.env.MASHED_FOLDER || "game-data/files");
    await site.stop();
    await page.goto(site.url + "index.html?betaPerformance=1");
    await expect(page.locator("#offline-status")).toHaveText("Ready to play offline.");
    const gpu = await page.locator("#viewport canvas").evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext("webgl2")!;
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      return debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
    });
    console.log("WebGL renderer", gpu);
    expect(gpu).not.toBe("");
    expect(gpu).not.toMatch(/swiftshader|llvmpipe|software|basic render|softpipe|warp/i);
    await page.locator("#player-count").selectOption("4");
    await expect(page.locator("#settings-graphics")).toHaveValue("quality");
    await loadOfflineTrack(page, track, checkpoints);
    for (const [index, slot] of ["one", "two", "three", "four"].entries()) {
      const car = cars[index]!;
      await page.locator("#vehicle-select-" + slot).click();
      await page.locator(".catalog-card").filter({ hasText: car }).click();
      await page.locator("#vehicle-catalog-confirm").click();
      await expect(page.locator("#runtime-status")).toContainText(`P${index + 1} uses ${car}`);
      await page.locator("#driver-select-" + slot).selectOption("hard");
    }
    await page.locator("#start-race").click();
    await expect(page.locator("#state-badge")).toHaveAttribute("data-state", "race");
    await expect(page.locator("#asset-status")).not.toContainText(/Audio unavailable|Using synthesized audio/);
    const handle = await page.waitForFunction(
      () => (window as Window & { __MASHED_BETA_REPORT__?: BetaReport }).__MASHED_BETA_REPORT__,
      undefined, { polling: 250, timeout: 20_000 },
    );
    const report = await handle.jsonValue();
    if (!report) throw new Error("Missing performance report");
    console.log(track, JSON.stringify(report));
    await writeFile(testInfo.outputPath("performance.json"), JSON.stringify({
      platform: process.platform, arch: process.arch, browser: browser.version(), gpu, track, cars, report,
    }, null, 2) + "\n");
    expect(report.peakDraws).toBeGreaterThan(0);
    expect(report.peakTriangles).toBeGreaterThan(0);
    expect(await page.locator("#metric-checkpoint").textContent()).toMatch(/^[1-9]\d* \//);
    expect(Object.entries(report.checks).filter(([, passed]) => !passed)).toEqual([]);
  });
}
