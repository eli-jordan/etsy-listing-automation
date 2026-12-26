import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { everyPageFiles } from "./everyPageFiles.ts";
import { iconWeights } from "./iconWeights.ts";
import { preloadLayers } from "./preloadLayers.ts";

// Dev proxies /api to uvicorn (etsy-listings ui, default port 8000); the
// production build's dist/ is served by that same FastAPI app with an SPA
// fallback, so no proxy is needed there.
export default defineConfig({
  plugins: [react(), tailwindcss(), iconWeights(), preloadLayers()],
  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    // The buyer simulator's pages are a page of their own, served only by a simulator.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        simulator: fileURLToPath(new URL("simulator.html", import.meta.url)),
      },
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [{ name: everyPageFiles() }],
        },
      },
    },
  },
});
