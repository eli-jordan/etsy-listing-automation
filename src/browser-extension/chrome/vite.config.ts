// The service worker and the popup: ES modules, which an MV3 extension page and a
// `"type": "module"` service worker load. The content script is a classic script, so it
// builds separately (vite.content.config.ts). scripts/build_extension.py sets
// EXTENSION_OUT_DIR to its staging folder.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export const outDir = process.env.EXTENSION_OUT_DIR ?? "dist";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir,
    emptyOutDir: true,
    target: "chrome120",
    modulePreload: false,
    rollupOptions: {
      input: { popup: "popup.html", "service-worker": "src/background/service-worker.ts" },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
