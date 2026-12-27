/// <reference lib="webworker" />

import {
  parseBspWorld,
  parseDff,
  parseMts,
  parsePiTextureDictionary,
  parseRwsSoundDictionary,
} from "@mashed/assets";

import type {
  CompressionReport,
  LoadAssetRequest,
  LoadAssetResponse,
  LoadedAsset,
} from "./loading-protocol.js";
import { loadCompressed } from "./compressed-assets.js";
import { transferablesIn } from "./transferables.js";

const worker = self as DedicatedWorkerGlobalScope;

worker.onmessage = async (message: MessageEvent<LoadAssetRequest>): Promise<void> => {
  const request = message.data;
  try {
    const startedAt = performance.now();
    let asset: LoadedAsset;
    let compression: CompressionReport | undefined;
    switch (request.kind) {
      case "ktx2":
      case "opus":
        ({ asset, compression } = await loadCompressed(request));
        break;
      case "mts":
        asset = { kind: "mts", data: parseMts(request.buffer) };
        break;
      case "dff":
        asset = { kind: "dff", data: parseDff(request.buffer) };
        break;
      case "txd":
        asset = { kind: "txd", data: parsePiTextureDictionary(request.buffer) };
        break;
      case "bsp":
        asset = { kind: "bsp", data: parseBspWorld(request.buffer) };
        break;
      case "rws":
        asset = { kind: "rws", data: parseRwsSoundDictionary(request.buffer) };
        break;
    }
    const transfer = transferablesIn(asset);
    const response: LoadAssetResponse = {
      id: request.id,
      ok: true,
      ...(compression && { compression }),
      asset,
      parseMilliseconds: performance.now() - startedAt,
      transferredBytes: transfer.reduce((total, buffer) => total + buffer.byteLength, 0),
    };
    worker.postMessage(response, { transfer });
  } catch (error) {
    const response: LoadAssetResponse = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    worker.postMessage(response);
  }
};
