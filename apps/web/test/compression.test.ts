import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";

import { encodeTextures, transcodeTextures } from "../src/basis-textures.js";
import { nodeBasis } from "../src/compression-validation.js";
import { prepareCached } from "../src/compressed-assets.js";
import { ContentStore } from "../src/content-store.js";
import { decodeBank, encodeBank } from "../src/opus-bank.js";

describe("local media codecs", () => {
  it("encodes flipped sRGB KTX2 and transcodes the entire rectangular mip chain", async () => {
    const module = await nodeBasis();
    const rgba = new Uint8Array(64 * 32 * 4);
    rgba.fill(255, rgba.length / 2);
    const packed = encodeTextures(module, { flags: 0, textures: [{
      name: "test", filterFlags: 0x1104, maskName: "",
      mipmaps: [{ width: 64, height: 32, depth: 32, stride: 256, pixelFormat: "rgba32", alphaMode: "mask", rgba }],
    }] });
    const data = packed[0]!.ktx2;
    expect([...data.slice(0, 7)]).toEqual([0xab, 75, 84, 88, 32, 50, 48]);
    expect(data.length).toBeLessThan(rgba.length);
    for (const format of ["bc7", "astc", "etc2"] as const) {
      const [texture] = transcodeTextures(module, packed, format);
      expect(texture).toMatchObject({ name: "test", alphaMode: "mask", filterFlags: 0x1104, format });
      expect(texture!.mipmaps.map(({ width, height, data }) => [width, height, data.length])).toEqual([
        [64, 32, 2048], [32, 16, 512], [16, 8, 128], [8, 4, 32], [4, 2, 16], [2, 1, 16], [1, 1, 16],
      ]);
      if (format === "etc2") {
        // The ETC2 EAC alpha base for the first block must be opaque after the Y flip.
        const blocks = texture!.mipmaps[0]!.data;
        expect(blocks[0]).toBeGreaterThan(240);
        expect(blocks[blocks.length - 16]).toBeLessThan(15);
      }
    }
    expect(() => transcodeTextures(module, [{ ...packed[0]!, ktx2: data.slice(0, 60) }], "bc7")).toThrow();
  });

  it("preserves sample boundaries and compensates Opus delay, including the final partial frame", async () => {
    const pcm16 = Int16Array.from({ length: 22073 }, (_, i) => Math.round(12000 * Math.sin(i / 7)));
    const sample = { name: "test", channelCount: 1 as const, sampleRate: 22050, pcm16 };
    const packed = await encodeBank({ sounds: [sample, { ...sample, name: "short", pcm16: pcm16.slice(0, 137) }] });
    expect(packed[0]!.packets.reduce((bytes, p) => bytes + p.length, 0)).toBeLessThan(pcm16.byteLength / 2);
    const { sounds } = await decodeBank(packed);
    expect(sounds.map((s) => [s.name, s.sampleRate, s.pcm16.length])).toEqual([
      ["test", 22050, 22073], ["short", 22050, 137],
    ]);
    for (const sound of sounds) {
      const error = sound.pcm16.reduce((sum, value, i) => sum + Math.abs(value - pcm16[i]!), 0);
      expect(error / sound.pcm16.length).toBeLessThan(1500);
    }
    packed[0]!.packets.pop();
    await expect(decodeBank(packed)).rejects.toThrow("Invalid Opus sample");
  });
});

describe("disposable compression cache", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reuses by source hash, repairs corrupt copies and survives quota failures without touching originals", async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("IDBKeyRange", IDBKeyRange);
    const store = await ContentStore.open();
    const manifest = { version: 1 as const, catalog: { version: 1 as const, tracks: [], vehicles: [] },
      hashes: { first: "a", second: "b" }, total: 2, bytes: 2 };
    for (const hash of ["a", "b"]) await store.savePending(manifest, { hash, bytes: new TextEncoder().encode(hash).buffer });
    await store.activate(manifest);
    const encode = vi.fn((buffer: ArrayBuffer) => new Uint8Array(buffer));
    const load = (hash: string) => prepareCached(store, { kind: "opus", hash }, encode, (payload) => {
      if (payload.length !== 1) throw new Error("corrupt");
      return { kind: "rws", data: { sounds: [] } };
    });
    expect((await load("a")).compression).toEqual({ cache: "saved", bytes: 1 });
    const read = vi.spyOn(store, "blob");
    expect((await load("a")).compression.cache).toBe("hit");
    expect(read).not.toHaveBeenCalled();
    expect((await load("b")).compression.cache).toBe("saved");
    const corrupt = await store.derived("v1:opus:a") as { packed: Uint8Array };
    corrupt.packed[0] = 0;
    await store.saveDerived("v1:opus:a", corrupt);
    expect((await load("a")).compression.cache).toBe("saved");
    expect(encode).toHaveBeenCalledTimes(3);
    await store.clearDerived();
    expect(await store.derived("v1:opus:b")).toBeUndefined();
    vi.spyOn(store, "saveDerived").mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
    expect((await load("a")).compression.cache).toBe("temporary");
    expect(await store.manifest("active")).toEqual(manifest);
    expect(await (await store.blob("a"))!.text()).toBe("a");
    store.close();
  });
});
