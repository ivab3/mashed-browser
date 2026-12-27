import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { parsePiTextureDictionary, parseRwsSoundDictionary } from "@mashed/assets";
import type { IBasisModule } from "ktx2-encoder";
import { encodeTextures, transcodeTextures } from "./basis-textures.js";
import { ContentStore } from "./content-store.js";
import type { CompressionReport, CompressionRequest, LoadedAsset } from "./loading-protocol.js";

interface Prepared {
  asset: LoadedAsset;
  compression: CompressionReport;
}

let basis: Promise<IBasisModule> | undefined;
async function getBasis(): Promise<IBasisModule> {
  const { BrowserBasisEncoder } = await import("ktx2-encoder");
  basis ??= new BrowserBasisEncoder().init().catch((error) => { basis = undefined; throw error; });
  return basis;
}

// Cover packet boundaries and metadata as well as payloads. Avoid expanding
// typed arrays into millions of JSON properties just to check the cache.
function fingerprint(key: string, packed: unknown) {
  const hash = sha256.create();
  let bytes = 0;
  const metadata = JSON.stringify([key, packed], (_key, value: unknown) => {
    if (!(value instanceof Uint8Array)) return value;
    hash.update(value);
    bytes += value.byteLength;
    return value.byteLength;
  });
  hash.update(new TextEncoder().encode(metadata));
  return { digest: bytesToHex(hash.digest()), bytes };
}

export async function prepareCached<T>(
  store: ContentStore, request: CompressionRequest,
  encode: (input: ArrayBuffer) => T | Promise<T>,
  decode: (packed: T) => LoadedAsset | Promise<LoadedAsset>,
): Promise<Prepared> {
  // Cache portable KTX2, never the GPU-specific blocks for this machine.
  const key = `v1:${request.kind}:${request.hash}`;
  const cached = await store.derived(key) as { digest: string; packed: T } | undefined;
  if (cached) {
    try {
      const { digest, bytes } = fingerprint(key, cached.packed);
      if (digest === cached.digest) {
        const asset = await decode(cached.packed);
        return { asset, compression: { cache: "hit", bytes } };
      }
    } catch { /* Rebuild an unreadable copy from the original below. */ }
  }
  const source = await store.blob(request.hash);
  if (!source) throw new Error("Missing original resource");
  const packed = await encode(await source.arrayBuffer());
  const asset = await decode(packed);
  const { digest, bytes } = fingerprint(key, packed);
  const compression: CompressionReport = { cache: "saved", bytes };
  try { await store.saveDerived(key, { digest, packed }); }
  catch { compression.cache = "temporary"; }
  return { asset, compression };
}

export async function loadCompressed(request: CompressionRequest): Promise<Prepared> {
  const store = await ContentStore.open();
  try {
    if (request.kind === "ktx2") {
      const module = await getBasis();
      return await prepareCached(store, request,
        (input) => encodeTextures(module, parsePiTextureDictionary(input)),
        (packed) => ({ kind: "ktx2", data: { textures: transcodeTextures(module, packed, request.format) } }));
    }
    const { encodeBank, decodeBank } = await import("./opus-bank.js");
    return await prepareCached(store, request,
      (input) => encodeBank(parseRwsSoundDictionary(input)),
      async (packed) => ({ kind: "rws", data: await decodeBank(packed) }));
  } finally { store.close(); }
}
