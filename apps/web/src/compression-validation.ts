import { parseCourseLua, parsePiTextureDictionary, parseRwsSoundDictionary } from "@mashed/assets";
import type { IBasisModule } from "ktx2-encoder";
import { encodeTextures, transcodeTextures } from "./basis-textures.js";
import type { ImportFiles } from "./browser-import.js";
import type { LocalContentCatalog } from "./local-content-catalog.js";
import { decodeBank, encodeBank } from "./opus-bank.js";
import { playableTrackFiles } from "./track-resource-role.js";
import { transferablesIn } from "./transferables.js";

// The package exports a filesystem loader under Node and a fetch loader in the Worker.
export async function nodeBasis(): Promise<IBasisModule> {
  const { NodeBasisEncoder } = await import("ktx2-encoder") as unknown as {
    NodeBasisEncoder: new () => { init(): Promise<IBasisModule> };
  };
  return new NodeBasisEncoder().init();
}

function payloadBytes(value: unknown): number {
  return transferablesIn(value).reduce((sum, buffer) => sum + buffer.byteLength, 0);
}

/** Optional local check. Only counts and sizes leave the in-memory codec round trip. */
export async function validateCompression(files: ImportFiles, catalog: LocalContentCatalog) {
  const module = await nodeBasis();
  const paths = new Set<string>();
  for (const track of catalog.tracks.filter((track) => track.available)) {
    const descriptor = track.files.find((entry) => entry.name === "course.lua")!;
    const course = parseCourseLua(await files.get(descriptor.url.slice(6))!.text());
    for (const file of playableTrackFiles(track.files, course)) {
      if (/\.txd$/i.test(file.name)) paths.add(file.url.slice(6));
    }
  }
  for (const vehicle of catalog.vehicles) {
    if (vehicle.texture) paths.add(vehicle.texture.url.slice(6));
  }
  const textures = { dictionaries: paths.size, count: 0, rgbaBytes: 0, ktx2Bytes: 0, blockBytes: 0 };
  for (const path of paths) {
    const original = parsePiTextureDictionary(await files.get(path)!.arrayBuffer());
    const packed = encodeTextures(module, original);
    textures.count += original.textures.length;
    textures.rgbaBytes += payloadBytes(original);
    textures.ktx2Bytes += payloadBytes(packed);
    for (const format of ["bc7", "astc", "etc2"] as const) {
      const blocks = transcodeTextures(module, packed, format);
      if (format === "bc7") textures.blockBytes += payloadBytes(blocks);
      for (const [index, texture] of original.textures.entries()) {
        const output = blocks[index];
        const base = texture.mipmaps[0]!;
        if (!output || texture.name !== output.name || texture.filterFlags !== output.filterFlags
          || base.alphaMode !== output.alphaMode || base.width !== output.mipmaps[0]?.width
          || base.height !== output.mipmaps[0]?.height) throw new Error(`${path}: ${format} mismatch`);
      }
    }
  }
  const bank = files.get("toastaudio/pc/audio/pcdics/permdict.rws");
  if (!bank) return { textures };
  const original = parseRwsSoundDictionary(await bank.arrayBuffer());
  const packed = await encodeBank(original);
  const decoded = await decodeBank(packed);
  for (const [index, sound] of original.sounds.entries()) {
    const output = decoded.sounds[index];
    if (!output || output.name !== sound.name || output.sampleRate !== sound.sampleRate
      || output.pcm16.length !== sound.pcm16.length) throw new Error(`Opus mismatch at sample ${index}`);
  }
  return { textures, audio: { count: decoded.sounds.length, pcmBytes: payloadBytes(original), opusBytes: payloadBytes(packed) } };
}
