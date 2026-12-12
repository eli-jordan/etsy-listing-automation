import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "vite";
import { CACHE, catalogue, fontFile } from "./server/fonts-cache.mjs";

// SPIKE, throwaway: a deliberately small backend inside the dev server.
//   GET  /api/fonts/catalogue          Google Fonts families, by popularity
//   GET  /api/fonts/file?family&weight the TTF both renderers use
//   GET  /api/project, POST /api/project   the editor's saved state (for the Node renderer)
//   POST /api/upload?name              save an uploaded picture under public/uploads
const PROJECT = path.join(CACHE, "project.json");
const UPLOADS = path.resolve("public/uploads");

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

const api = {
  name: "spike-api",
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = new URL(req.url, "http://x");
      try {
        if (url.pathname === "/api/fonts/catalogue") {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(await catalogue()));
        } else if (url.pathname === "/api/fonts/file") {
          const { file, weight } = await fontFile(url.searchParams.get("family"), Number(url.searchParams.get("weight") ?? 400));
          res.setHeader("content-type", "font/ttf");
          res.setHeader("x-font-weight", String(weight));
          res.setHeader("cache-control", "max-age=86400");
          res.end(await readFile(file));
        } else if (url.pathname === "/api/project" && req.method === "GET") {
          res.setHeader("content-type", "application/json");
          res.end(existsSync(PROJECT) ? await readFile(PROJECT) : "null");
        } else if (url.pathname === "/api/project" && req.method === "POST") {
          await mkdir(CACHE, { recursive: true });
          await writeFile(PROJECT, await body(req));
          res.end("ok");
        } else if (url.pathname === "/api/upload" && req.method === "POST") {
          await mkdir(UPLOADS, { recursive: true });
          const name = `${Date.now().toString(36)}-${(url.searchParams.get("name") ?? "upload").replace(/[^A-Za-z0-9._-]+/g, "-")}`;
          await writeFile(path.join(UPLOADS, name), await body(req));
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ src: `uploads/${name}` }));
        } else next();
      } catch (e) {
        res.statusCode = 500;
        res.end(String(e?.message ?? e));
      }
    });
  },
};

export default defineConfig({
  base: "./",
  plugins: [react(), api],
  server: { watch: { ignored: ["**/cache/**", "**/out/**", "**/public/uploads/**"] } },
  build: { rollupOptions: { input: { index: "index.html", render: "render.html" } } },
});
