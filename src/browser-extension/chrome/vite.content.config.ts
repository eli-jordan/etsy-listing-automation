// The content script: one classic script (Chrome doesn't load content scripts as
// modules), with React and the panel's stylesheet inlined.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { outDir } from "./vite.config.ts";

export default defineConfig({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir,
    emptyOutDir: false,
    target: "chrome120",
    lib: {
      entry: "src/content/content.tsx",
      formats: ["iife"],
      name: "studioAssist",
      fileName: () => "content.js",
    },
  },
});
