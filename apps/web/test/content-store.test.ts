import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contentHash, ContentStore, readCachedContentFile, type StoredContent } from "../src/content-store.js";

function manifest(hash: string): StoredContent {
  return { version: 1, catalog: { version: 1, tracks: [], vehicles: [] },
    hashes: { "toastart/test.dff": hash }, total: 1, bytes: 4 };
}

beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); });

describe("persistent local library", () => {
  it("restores an active library and its file after reopening the database", async () => {
    const first = await ContentStore.open();
    const saved = manifest("first");
    await first.savePending(saved, { hash: "first", bytes: new TextEncoder().encode("data").buffer });
    await first.activate(saved);
    first.close();
    const reopened = await ContentStore.open();
    expect(await reopened.manifest("active")).toEqual(saved);
    expect(await reopened.manifest("pending")).toBeUndefined();
    expect(await (await readCachedContentFile(saved, "toastart/test.dff", "test.dff")).text()).toBe("data");
    reopened.close();
  });

  it("reads legacy Blobs and repairs same-size archive bytes under a valid hash", async () => {
    const store = await ContentStore.open();
    const bytes = new TextEncoder().encode("data").buffer;
    const hash = await contentHash(bytes);
    const saved = manifest(hash);
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("mashed-local-content", 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const writeLegacy = (value: string) => new Promise<void>((resolve, reject) => {
      const tx = legacy.transaction("blobs", "readwrite");
      tx.objectStore("blobs").put(new Blob([value]), hash);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    await writeLegacy("data");
    expect(await store.hasVerifiedBlob(hash, 4)).toBe(true);
    expect(await store.hasVerifiedBlob(hash, 5)).toBe(false);
    await writeLegacy("PIZ\0");
    legacy.close();
    expect(await store.hasVerifiedBlob(hash, 4)).toBe(false);
    await store.savePending(saved, { hash, bytes });
    await store.activate(saved);
    store.close();
    const reopened = await ContentStore.open();
    expect(await reopened.hasVerifiedBlob(hash, 4)).toBe(true);
    expect(await (await reopened.blob(hash))?.text()).toBe("data");
    reopened.close();
  });

  it("keeps the previous library while interrupted work remains resumable", async () => {
    const store = await ContentStore.open();
    await store.savePending(manifest("old"), { hash: "old", bytes: new TextEncoder().encode("old!").buffer });
    await store.activate(manifest("old"));
    const partial = { ...manifest("new"), total: 2 };
    await store.savePending(partial, { hash: "new", bytes: new TextEncoder().encode("new!").buffer });
    await expect(store.activate(partial)).rejects.toThrow("incomplete");
    store.close();
    const reopened = await ContentStore.open();
    expect(await reopened.manifest("active")).toEqual(manifest("old"));
    expect(await reopened.manifest("pending")).toEqual(partial);
    expect(await (await reopened.blob("new"))?.text()).toBe("new!");
    reopened.close();
  });

  it("prunes orphaned payloads while retaining active and pending libraries", async () => {
    const store = await ContentStore.open();
    await store.savePending(manifest("orphan"), { hash: "orphan", bytes: new TextEncoder().encode("gone").buffer });
    await store.savePending(manifest("active"), { hash: "active", bytes: new TextEncoder().encode("keep").buffer });
    await store.activate(manifest("active"));
    await store.savePending(manifest("pending"), { hash: "pending", bytes: new TextEncoder().encode("work").buffer });
    await store.prune();
    expect(await store.blob("orphan")).toBeUndefined();
    expect(await store.blob("active")).toBeInstanceOf(Blob);
    expect(await store.blob("pending")).toBeInstanceOf(Blob);
    store.close();
  });

  it("reports evicted or missing cached data with a repair action", async () => {
    await expect(readCachedContentFile(manifest("missing"), "toastart/test.dff", "test.dff"))
      .rejects.toThrow("import the folder again");
  });
});
