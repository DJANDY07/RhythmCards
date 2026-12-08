import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { LocalPreviewResolver } from "./src/server/previewResolver";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROCESSED_DIR = path.resolve(__dirname, "..", "data", "processed");
const PREVIEW_CACHE_PATH = path.resolve(PROCESSED_DIR, "preview-runtime-cache.json");

const ALLOWED_JSON = new Set([
  "game-catalog.json",
  "game-collections.json",
  "game-achievements.json",
]);

const MIME_MAP: Record<string, string> = {
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function readBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("payload_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function createLocalDataMiddleware() {
  const resolver = new LocalPreviewResolver(PREVIEW_CACHE_PATH);

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = (req.url || "").split("?")[0];

    // On-demand official public preview resolver (iTunes JP/US/CN + Deezer) with disk cache
    if (rawUrl === "/api/resolve-previews" && req.method === "POST") {
      void (async () => {
        try {
          const text = await readBody(req);
          const body = JSON.parse(text) as {
            items?: { id: string; title: string; artist: string }[];
          };
          const items = Array.isArray(body.items)
            ? body.items
                .filter((x) => x && typeof x.id === "string" && typeof x.title === "string")
                .map((x) => ({
                  id: x.id,
                  title: x.title,
                  artist: typeof x.artist === "string" ? x.artist : "",
                }))
            : [];
          const resolved = await resolver.resolveBatch(items);
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ resolved }));
        } catch {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ resolved: {} }));
        }
      })();
      return;
    }

    if (!rawUrl.startsWith("/data/")) {
      next();
      return;
    }
    const rel = decodeURIComponent(rawUrl.slice("/data/".length));
    let targetPath: string | null = null;
    if (ALLOWED_JSON.has(rel)) {
      targetPath = path.resolve(PROCESSED_DIR, rel);
    } else if (rel.startsWith("local-covers/")) {
      const candidate = path.resolve(PROCESSED_DIR, rel);
      const coversRoot = path.resolve(PROCESSED_DIR, "local-covers");
      const ext = path.extname(candidate).toLowerCase();
      if (candidate.startsWith(coversRoot + path.sep) && ext !== ".json" && ext in MIME_MAP) {
        targetPath = candidate;
      }
    }
    if (!targetPath || !fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
      res.statusCode = 404;
      res.end("Not Found");
      return;
    }
    const ext = path.extname(targetPath).toLowerCase();
    res.setHeader("Content-Type", MIME_MAP[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", ext === ".json" ? "no-cache" : "public, max-age=3600");
    if (ext === ".json") {
      void fs.promises
        .readFile(targetPath)
        .then((buf) => res.end(buf))
        .catch(() => {
          if (!res.headersSent) res.statusCode = 500;
          res.end();
        });
      return;
    }
    const stream = fs.createReadStream(targetPath);
    res.on("close", () => stream.destroy());
    stream.on("error", () => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
    stream.pipe(res);
  };
}

function localProcessedDataPlugin(): Plugin {
  const middleware = createLocalDataMiddleware();
  return {
    name: "rhythmcards-local-data",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

interface CatalogLike {
  cards?: Record<string, { cover?: string | null; coverFallback?: string | null }>;
}

function bundleStaticDataPlugin(): Plugin {
  let outDir = path.resolve(__dirname, "dist");
  return {
    name: "rhythmcards-bundle-static-data",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const destDataDir = path.join(outDir, "data");
      fs.mkdirSync(destDataDir, { recursive: true });

      for (const name of ["game-collections.json", "game-achievements.json"]) {
        const src = path.join(PROCESSED_DIR, name);
        if (!fs.existsSync(src)) {
          throw new Error(`Missing required game data file: ${src}`);
        }
        fs.copyFileSync(src, path.join(destDataDir, name));
      }

      const catalogSrc = path.join(PROCESSED_DIR, "game-catalog.json");
      if (!fs.existsSync(catalogSrc)) {
        throw new Error(`Missing required game data file: ${catalogSrc}`);
      }
      const catalog = JSON.parse(fs.readFileSync(catalogSrc, "utf-8")) as CatalogLike;
      const iidxRoot = path.resolve(PROCESSED_DIR, "local-covers", "iidx");
      const destIidxDir = path.join(destDataDir, "local-covers", "iidx");
      const copied = new Set<string>();
      let promotedRemote = 0;

      for (const card of Object.values(catalog.cards || {})) {
        const cover = card.cover || null;
        if (!cover || !cover.startsWith("local-covers/")) continue;

        if (cover.startsWith("local-covers/iidx/")) {
          const srcCover = path.resolve(PROCESSED_DIR, cover);
          if (srcCover.startsWith(iidxRoot + path.sep) && fs.existsSync(srcCover)) {
            if (!copied.has(cover)) {
              fs.mkdirSync(destIidxDir, { recursive: true });
              fs.copyFileSync(srcCover, path.join(destDataDir, cover));
              copied.add(cover);
            }
            continue;
          }
        }

        // Non-IIDX (or missing local) covers switch to remote coverFallback for lightweight static hosting
        card.cover = card.coverFallback || null;
        card.coverFallback = null;
        promotedRemote += 1;
      }

      fs.writeFileSync(path.join(destDataDir, "game-catalog.json"), JSON.stringify(catalog), "utf-8");
      fs.writeFileSync(path.join(outDir, ".nojekyll"), "", "utf-8");
      console.log(
        `[rhythmcards-static-data] bundled 3 JSON + ${copied.size} IIDX covers, promoted ${promotedRemote} remote covers`
      );
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "./",
  plugins: [react(), localProcessedDataPlugin(), bundleStaticDataPlugin()],
  server: {
    port: 5173,
    strictPort: false,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
