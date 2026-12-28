import { expect, type Page } from "@playwright/test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

export async function importLibrary(page: Page, kind: "folder" | "disc", directory: string): Promise<void> {
  const files = kind === "folder" ? resolve(directory) : readdirSync(directory)
    .filter((name) => /\.(cue|bin)$/i.test(name)).map((name) => resolve(directory, name));
  if (kind === "disc") expect(files).toHaveLength(2);
  const chooser = page.waitForEvent("filechooser");
  await page.locator(`#import-${kind}`).click();
  await (await chooser).setFiles(files);
  await page.waitForFunction(() => {
    const status = document.querySelector("#import-status")!.textContent ?? "";
    return document.querySelector("#offline-status")!.textContent === "Ready to play offline."
      || (document.querySelector("#state-badge")!.textContent === "menu"
        && !status.startsWith("Choose a game folder") && !status.startsWith("Library saved"));
  }, undefined, { timeout: 90_000 });
  expect(await page.locator("#import-status").textContent()).toContain("Choose a game folder");
  await expect(page.locator("#offline-status")).toHaveText("Ready to play offline.");
}

export const tracks = { City: 117, Neustein: 72, Arctic: 94, Warzone: 136 };

export async function loadOfflineTrack(page: Page, track: string, checkpoints: number): Promise<void> {
  await page.locator("#track-select").click();
  await page.locator(".catalog-card").filter({ hasText: track }).click();
  await expect(page.locator("#track-select-detail")).toContainText(`${checkpoints} checkpoints`);
  await expect(page.locator("#local-content-status")).toContainText(`${track} is loaded from browser storage`);
}
