import { test as base, expect } from "@playwright/test";
import { once } from "node:events";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { extname, relative, resolve, sep } from "node:path";

const mime: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain",
};

interface ProductionSite {
  url: string;
  stop(): Promise<void>;
}

export const test = base.extend<{ site: ProductionSite }>({
  site: async ({ page, browser }, use) => {
    const dist = resolve("apps/web/dist");
    const files = new Map<string, Buffer>();
    for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue;
      const path = resolve(entry.parentPath, entry.name);
      const name = relative(dist, path).split(sep).join("/");
      const allowed = /^(index\.html|sw\.js|manifest\.webmanifest|icon-(192|512)\.png|licenses\/[\w-]+\.txt|assets\/[\w.-]+\.(css|js|wasm))$/;
      if (!entry.isFile() || !allowed.test(name)) throw new Error(`Unexpected build output: ${name}`);
      files.set("/play/" + name, readFileSync(path));
    }
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const server = createServer((request, response) => {
      const path = new URL(request.url!, "http://localhost").pathname;
      const name = path === "/play/" ? "/play/index.html" : path;
      const bytes = files.get(name);
      if (!bytes || request.method !== "GET") {
        if (path !== "/favicon.ico") errors.push(`${request.method} ${path}`);
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "Content-Type": mime[extname(name)]!, "Cache-Control": "no-store" });
      response.end(bytes);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test address");
    const url = `http://127.0.0.1:${address.port}/play/`;
    const stop = async (): Promise<void> => {
      if (!server.listening) return;
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    };
    console.log(process.platform, process.arch, browser.browserType().name(), browser.version());
    try {
      await use({ url, stop });
    } finally {
      await stop();
      expect(errors).toEqual([]);
    }
  },
});
