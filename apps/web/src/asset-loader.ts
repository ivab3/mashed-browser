import type {
  AssetKind,
  CompressionRequest,
  CompressionReport,
  LoadAssetRequest,
  LoadAssetResponse,
  LoadedAsset,
} from "./loading-protocol.js";

export interface AssetLoadResult {
  asset: LoadedAsset;
  parseMilliseconds: number;
  transferredBytes: number;
  compression?: CompressionReport;
}

interface PendingRequest {
  resolve: (result: AssetLoadResult) => void;
  reject: (error: Error) => void;
}

function assetKind(fileName: string): AssetKind {
  const extension = fileName.split(".").pop()?.toLocaleLowerCase("en-US");
  if (extension === "dff" || extension === "txd" || extension === "bsp" || extension === "rws" || extension === "mts") {
    return extension;
  }
  throw new Error(`Unsupported asset extension in ${fileName}`);
}

export class AssetLoadingClient {
  #worker: Worker | undefined;
  #idleTimer: ReturnType<typeof setTimeout> | undefined;
  #usingCodecs = false;
  #disposed = false;
  readonly #pending = new Map<number, PendingRequest>();
  #nextId = 1;

  #createWorker(): Worker {
    const worker = new Worker(new URL("./loading.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (message: MessageEvent<LoadAssetResponse>): void => {
      const response = message.data;
      const pending = this.#pending.get(response.id);
      if (!pending) {
        return;
      }
      this.#pending.delete(response.id);
      // Basis reserves a large WASM heap. Release it once the garage/track
      // loading burst ends, without interrupting concurrent audio requests.
      if (this.#usingCodecs && !this.#pending.size) {
        this.#idleTimer = setTimeout(() => this.#stopWorker(), 10_000);
      }
      if (response.ok) {
        pending.resolve({
          ...(response.compression && { compression: response.compression }),
          asset: response.asset,
          parseMilliseconds: response.parseMilliseconds,
          transferredBytes: response.transferredBytes,
        });
      } else {
        pending.reject(new Error(response.error));
      }
    };
    worker.onerror = (event): void => {
      this.#stopWorker();
      const error = new Error(event.message || "Asset loading Worker failed");
      for (const pending of this.#pending.values()) {
        pending.reject(error);
      }
      this.#pending.clear();
    };
    return worker;
  }

  #stopWorker(): void {
    clearTimeout(this.#idleTimer);
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#usingCodecs = false;
  }

  async load(file: File): Promise<AssetLoadResult> {
    const buffer = await file.arrayBuffer();
    return this.#send({ id: this.#nextId++, kind: assetKind(file.name), buffer }, [buffer]);
  }

  loadCompressed(request: CompressionRequest): Promise<AssetLoadResult> {
    return this.#send({ ...request, id: this.#nextId++ }, []);
  }

  #send(request: LoadAssetRequest, transfer: ArrayBuffer[]): Promise<AssetLoadResult> {
    return new Promise<AssetLoadResult>((resolve, reject) => {
      if (this.#disposed) throw new Error("Asset loading client disposed");
      clearTimeout(this.#idleTimer);
      this.#worker ??= this.#createWorker();
      this.#usingCodecs ||= request.kind === "ktx2" || request.kind === "opus";
      this.#worker.postMessage(request, transfer);
      this.#pending.set(request.id, { resolve, reject });
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#stopWorker();
    for (const pending of this.#pending.values()) {
      pending.reject(new Error("Asset loading client disposed"));
    }
    this.#pending.clear();
  }
}
