import type { BlockFormat, BlockTexture } from "@mashed/renderer";
import type { BspWorld, DffModel, MtsInstances, PiTextureDictionary, RwsSoundDictionary } from "@mashed/assets";

export type AssetKind = "dff" | "txd" | "bsp" | "rws" | "mts";

export type LoadedAsset =
  | { kind: "mts"; data: MtsInstances }
  | { kind: "dff"; data: DffModel }
  | { kind: "ktx2"; data: { textures: BlockTexture[] } }
  | { kind: "txd"; data: PiTextureDictionary }
  | { kind: "bsp"; data: BspWorld }
  | { kind: "rws"; data: RwsSoundDictionary };

export type CompressionRequest =
  | { kind: "ktx2"; hash: string; format: BlockFormat }
  | { kind: "opus"; hash: string };

export type LoadAssetRequest = { id: number } & (
  | { kind: AssetKind; buffer: ArrayBuffer }
  | CompressionRequest
);

export interface CompressionReport {
  cache: "hit" | "saved" | "temporary";
  bytes: number;
}

export type LoadAssetResponse =
  | {
      id: number;
      ok: true;
      asset: LoadedAsset;
      parseMilliseconds: number;
      transferredBytes: number;
      compression?: CompressionReport;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };
