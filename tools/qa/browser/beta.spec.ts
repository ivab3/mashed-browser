import { expect, type Page } from "@playwright/test";
import { importLibrary, loadOfflineTrack, tracks } from "./library";
import { test } from "./production";

async function state(page: Page, expected: string): Promise<void> {
  await expect(page.locator("#state-badge")).toHaveAttribute("data-state", expected);
}

async function invalidDisc(page: Page): Promise<void> {
  await expect(page.locator("#import-disc")).toBeEnabled();
  await page.locator("#import-disc-input").setInputFiles({
    name: "missing.cue", mimeType: "text/plain", buffer: Buffer.from('FILE "missing.bin" BINARY'),
  });
  await expect(page.locator("#import-status")).toContainText("Select both the .cue and its .bin");
  await state(page, "menu");
}

test("fresh shell, rejected disc, offline simulation and keyboard", async ({ page, site }) => {
  await page.goto(site.url);
  await state(page, "menu");
  await expect(page.locator("#local-content-count")).toHaveText("No library yet");
  await invalidDisc(page);
  await expect(page.locator("#offline-status")).toContainText("Game cached");
  await page.locator("#settings-muted").check();
  await site.stop();
  await page.goto(site.url + "index.html?offline=1");
  await state(page, "menu");
  await expect(page.locator("#settings-muted")).toBeChecked();
  await page.locator("#player-count").selectOption("4");
  await page.locator("#start-race").click();
  await state(page, "race");
  await expect(page.locator("#metric-player-four-row")).toBeVisible();
  await page.keyboard.down("w");
  await expect.poll(async () => parseFloat(await page.locator("#metric-speed").innerText())).toBeGreaterThan(5);
  await page.keyboard.up("w");
  await expect.poll(async () => Number(await page.locator("#metric-draws").innerText())).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await state(page, "paused");
  await page.locator("#pause-race").click();
  await state(page, "race");
  await page.locator("#finish-race").click();
  await state(page, "results");
  await page.locator("#back-menu").click();
  await state(page, "menu");
});

test("suspended audio cannot block start, muted resume or unmute", async ({ page, site }) => {
  await page.addInitScript(() => {
    let attempts = 0;
    Object.defineProperty(window, "AudioContext", {
      value: class {
        state = "suspended";
        createGain() {
          return { gain: { setValueAtTime() {} }, connect() {}, disconnect() {} };
        }
        resume() {
          document.body.dataset.audioAttempts = String(++attempts);
          if (attempts === 1) return new Promise<void>(() => {});
          return Promise.reject(new Error("No audio output"));
        }
        close() {}
      },
    });
  });
  await page.goto(site.url);
  await state(page, "menu");
  await page.locator("#start-race").click();
  await expect(page.locator("body")).toHaveAttribute("data-audio-attempts", "1");
  await state(page, "race");
  await page.locator("#settings-muted").check();
  await page.locator("#pause-race").click();
  await state(page, "paused");
  await page.locator("#pause-race").click();
  await state(page, "race");
  await expect(page.locator("body")).toHaveAttribute("data-audio-attempts", "1");
  await page.locator("#settings-muted").uncheck();
  await expect(page.locator("#asset-status")).toContainText("Audio unavailable: No audio output");
  await state(page, "race");
});

test("simulated gamepad remapping, disconnect and moved device", async ({ page, site }) => {
  await page.addInitScript(() => {
    const pad = {
      connected: true, id: "QA pad", index: 0, mapping: "standard", axes: [0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(navigator, "getGamepads", {
      value: () => Array.from({ length: 4 }, (_, i) => pad.connected && pad.index === i ? structuredClone(pad) : null),
    });
    window.addEventListener("qa-pad", (event) => {
      const { index, pressed } = (event as CustomEvent).detail;
      pad.index = index;
      pad.connected = index >= 0;
      pad.buttons[4] = { pressed, value: pressed ? 1 : 0 };
    });
  });
  const input = (index: number, pressed = false) => page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent("qa-pad", { detail }));
  }, { index, pressed });
  await page.goto(site.url);
  await state(page, "menu");
  await page.locator("#gamepad-panel summary").click();
  const forward = page.locator('[data-gamepad-action="forward"]');
  await forward.click();
  await input(0, true);
  await expect(forward).toContainText("B4");
  await page.reload();
  await state(page, "menu");
  await expect(forward).toContainText("B4");
  await page.locator("#settings-muted").check();
  await page.locator("#start-race").click();
  await state(page, "race");
  await input(0, true);
  await expect.poll(async () => parseFloat(await page.locator("#metric-speed").innerText())).toBeGreaterThan(5);
  await input(-1);
  await state(page, "paused");
  await expect(page.locator("#paused-gamepads")).toContainText("P1 disconnected");
  await input(3);
  await expect(page.locator("#gamepad-device")).toHaveValue("3");
  await expect(page.locator("#paused-gamepads")).toContainText("reconnected");
  await state(page, "paused");
  await page.locator("#pause-race").click();
  await state(page, "race");
});

// Real sources are opt-in. Never copy them into the test server, build or reports.
for (const kind of ["folder", "disc"] as const) {
  const directory = process.env[kind === "folder" ? "MASHED_FOLDER" : "MASHED_DISC"];
  if (!directory) continue;

  test(`local ${kind} import, saved catalog and offline lap start`, async ({ page, site }) => {
    test.setTimeout(180_000);
    await page.goto(site.url);
    await state(page, "menu");
    await expect(page.locator("#offline-status")).toContainText("Game cached");
    await importLibrary(page, kind, directory);
    await invalidDisc(page);
    await site.stop();
    await page.goto(site.url + "index.html?offline=1");
    await state(page, "menu");
    await expect(page.locator("#local-content-count")).toHaveText("4 tracks · 15 vehicles");
    await expect(page.locator("#local-content-status")).toContainText("Saved library ready");
    if (kind === "disc") {
      await page.locator("#compression summary").click();
      await page.locator("#use-compression").check();
    }
    for (const [track, checkpoints] of Object.entries(tracks)) {
      await loadOfflineTrack(page, track, checkpoints);
    }
    await expect(page.locator("#track-select-image")).toBeVisible();
    await page.locator("#vehicle-select-one").click();
    await page.locator(".catalog-card").filter({ hasText: "Wildfire" }).click();
    await page.locator("#vehicle-catalog-confirm").click();
    await expect(page.locator("#runtime-status")).toContainText("P1 uses Wildfire");
    if (kind === "disc") {
      const textures = page.locator("#compression-status");
      await expect(textures).toHaveText(/KTX2 .*saved locally|GPU compression unavailable/);
      console.log(await textures.textContent());
    }
    await page.locator("#driver-select-one").selectOption("hard");
    await page.locator("#start-race").click();
    await state(page, "race");
    if (kind === "disc") {
      const bank = page.locator("#compression-status");
      await expect(bank).toHaveText(/Opus .*saved locally/);
      console.log(await bank.textContent());
    }
    await expect(page.locator("#asset-status")).not.toContainText(/Audio unavailable|Using synthesized audio/);
    await expect(page.locator("#metric-checkpoint")).toHaveText(/^[1-9]\d* \/ 136/, { timeout: 30_000 });
    await page.locator("#pause-race").click();
    await state(page, "paused");
    await page.locator("#pause-race").click();
    await state(page, "race");
  });
}
