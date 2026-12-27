import type { PiTextureDictionary, TxdAlphaMode } from "@mashed/assets";
import type { BlockFormat, BlockTexture } from "@mashed/renderer";
import type { IBasisEncoder, IBasisModule } from "ktx2-encoder";

// The bundled Basis module also exposes the KTX2 transcoder. Its JS wrapper only
// declares the encoder subset. Keep the extra embind surface here, in the Worker.
interface KtxFile {
  isValid(): boolean;
  isSRGB(): boolean;
  getWidth(): number;
  getHeight(): number;
  getLevels(): number;
  startTranscoding(): boolean;
  transcodeImage(dst: Uint8Array, level: number, layer: number, face: number,
    format: number, flags: number, channel0: number, channel1: number): boolean;
  close(): void;
  delete(): void;
}

interface BasisModule extends IBasisModule {
  KTX2File: new (bytes: Uint8Array) => KtxFile;
  BasisEncoder: new () => IBasisEncoder & {
    setStatusOutput(value: boolean): void;
    setMipSRGB(value: boolean): void;
  };
}

interface PackedTexture {
  name: string;
  filterFlags: number;
  alphaMode: TxdAlphaMode;
  ktx2: Uint8Array;
}

const targetId = { astc: 10, bc7: 6, etc2: 1 } as const;

export function encodeTextures(module: IBasisModule, dictionary: PiTextureDictionary): PackedTexture[] {
  return dictionary.textures.map(({ name, filterFlags, mipmaps }) => {
    const { width, height, rgba, alphaMode } = mipmaps[0]!;
    if (width > 4096 || height > 4096 || width * height > 4_194_304) throw new Error("Texture too large for Basis");
    const encoder = new (module as BasisModule).BasisEncoder();
    try {
      encoder.setStatusOutput(false);
      encoder.setCreateKTX2File(true);
      encoder.setUASTC(true);
      encoder.setPackUASTCFlags(1);
      encoder.setKTX2UASTCSupercompression(true);
      encoder.setKTX2AndBasisSRGBTransferFunc!(true);
      encoder.setPerceptual(true);
      encoder.setYFlip(true);
      const filter = filterFlags & 255;
      encoder.setMipGen(filter >= 3 && filter <= 6 && (mipmaps.length > 1 || !(filterFlags & 0x10000)));
      encoder.setMipSRGB(true);
      if (encoder.setSliceSourceImage(0, rgba, width, height, 0) === false) throw new Error("Invalid Basis input");
      const output = new Uint8Array(rgba.length + 65536);
      const length = encoder.encode(output);
      if (length <= 0 || length > output.length) throw new Error("Basis encoding failed");
      return { name, filterFlags, alphaMode, ktx2: output.slice(0, length) };
    } finally { encoder.delete(); }
  });
}

export function transcodeTextures(module: IBasisModule, packed: PackedTexture[], format: BlockFormat): BlockTexture[] {
  if (!packed.length) throw new Error("Empty KTX2 dictionary");
  return packed.map(({ name, filterFlags, alphaMode, ktx2 }) => {
    const file = new (module as BasisModule).KTX2File(ktx2);
    try {
      if (!file.isValid() || !file.isSRGB()) throw new Error("Invalid KTX2 texture");
      const width = file.getWidth();
      const height = file.getHeight();
      const levels = file.getLevels();
      const fullChain = 1 + Math.floor(Math.log2(Math.max(width, height)));
      if (!width || !height || width > 4096 || height > 4096 || width * height > 4_194_304
        || (levels !== 1 && levels !== fullChain) || !file.startTranscoding()) {
        throw new Error("Unsupported KTX2 texture");
      }
      const mipmaps = Array.from({ length: levels }, (_, level) => {
        const w = Math.max(1, width >> level);
        const h = Math.max(1, height >> level);
        // All three RGBA targets use 16 bytes per 4x4 block, including small mip tails.
        const data = new Uint8Array(16 * Math.ceil(w / 4) * Math.ceil(h / 4));
        if (!file.transcodeImage(data, level, 0, 0, targetId[format], 0, -1, -1)) {
          throw new Error("KTX2 transcode failed");
        }
        return { width: w, height: h, data };
      });
      return { name, filterFlags, alphaMode, format, mipmaps };
    } finally {
      file.close();
      file.delete();
    }
  });
}
