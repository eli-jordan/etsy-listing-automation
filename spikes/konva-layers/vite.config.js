// SPIKE, throwaway: two pages, the editor and the page Playwright renders in.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { rollupOptions: { input: { index: "index.html", render: "render.html" } } },
});
