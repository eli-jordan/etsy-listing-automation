import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// The layer renderer's two bundles (technical design, *The Node renderer*), one per mode:
//   node   -> dist-renderer/render.mjs: the shared core and protocol for Node. Konva and
//             @napi-rs/canvas stay external; `etsy-listings setup` installs them beside it.
//   parity -> dist-renderer/parity.js: the same protocol with Konva's browser build, for the
//             parity test only.
const entry = (file: string) => fileURLToPath(new URL(`renderer/${file}`, import.meta.url));
const NODE_EXTERNAL = [/^konva(\/|$)/, /^@napi-rs\/canvas(\/|$)/, /^node:/, ...builtinModules];

export default defineConfig(({ mode }) => {
  const node = mode !== "parity";
  return {
    publicDir: false,
    // React reads NODE_ENV, which library mode leaves for the host to define.
    ...(node ? {} : { define: { "process.env.NODE_ENV": JSON.stringify("production") } }),
    build: {
      outDir: "dist-renderer",
      emptyOutDir: false,
      minify: !node,
      target: node ? "node24" : "es2022",
      lib: {
        entry: entry(node ? "main.ts" : "parity.ts"),
        formats: ["es"],
        fileName: () => (node ? "render.mjs" : "parity.js"),
      },
      rollupOptions: { external: node ? NODE_EXTERNAL : [] },
    },
  };
});
