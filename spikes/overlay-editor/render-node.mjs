// SPIKE, throwaway. Render saved images with Konva's Node build on @napi-rs/canvas (Skia), from the
// same project file, fonts and pictures the editor uses.
//   node render-node.mjs [out/parity] [key ...]     every image with overlays when no keys are given
// Prints [{key, name, ms}] as JSON; writes <dir>/<name>.node.png and <dir>/<name>.node.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
// BACKEND=napi (default) | skia | canvas picks Konva's Node backend; PROJECT=<file> renders another project.
const BACKEND = process.env.BACKEND ?? "napi";
const T0 = performance.now();
const lib = await import({ napi: "@napi-rs/canvas", skia: "skia-canvas", canvas: "canvas" }[BACKEND]);
const canvasLib = lib.default ?? lib;
// node-canvas (Pango) only sees fonts registered before its first canvas, and Konva makes one on
// import: register every cached font file (Family-Name-700.ttf) before that.
if (BACKEND === "canvas") {
  const { readdirSync } = await import("node:fs");
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "cache/fonts");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".ttf"))) {
    const [, family, weight] = f.match(/^(.*)-(\d+)\.ttf$/);
    canvasLib.registerFont(path.join(dir, f), { family: family.replace(/-/g, " "), weight });
  }
}
await import(`konva/${BACKEND === "canvas" ? "canvas" : BACKEND}-backend`);
const { default: Konva } = await import("konva");
const { loadImage } = canvasLib;
const registerFont = {
  napi: (file, family) => canvasLib.GlobalFonts.registerFromPath(file, family),
  skia: (file, family) => canvasLib.FontLibrary.use(family, [file]),
  canvas: (file, family, weight) => canvasLib.registerFont(file, { family, weight: String(weight) }),
}[BACKEND];
const encode = {
  napi: (c) => c.encode("png"),
  skia: (c) => c.toBuffer("png"),
  canvas: (c) => c.toBuffer("image/png"),
}[BACKEND];
const REPEAT = Number(process.env.REPEAT ?? 0); // extra warm renders per image, timed separately
import { buildStage } from "./src/core/build.js";
import { sizedSvg, treeOf } from "./src/core/describe.js";
import { needs } from "./src/core/resolve.js";
import { keysWithOverlays, sceneFor } from "./src/core/scenes.js";
import { CACHE, fontFile } from "./server/fonts-cache.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const [outArg = "out/parity", ...keyArgs] = process.argv.slice(2);
const OUT = path.join(HERE, outArg);
await mkdir(OUT, { recursive: true });

const project = JSON.parse(await readFile(process.env.PROJECT ?? path.join(CACHE, "project.json"), "utf8"));
const keys = keyArgs.length ? keyArgs : keysWithOverlays(project);

const fonts = new Set();
async function ensureFont({ family, weight }) {
  const { file } = await fontFile(family, weight);
  if (fonts.has(file)) return;
  fonts.add(file);
  registerFont(file, family, weight);
}

const images = new Map();
function load(src) {
  if (!images.has(src)) {
    const file = path.join(HERE, "public", src.replace(/^\//, ""));
    images.set(
      src,
      src.endsWith(".svg") ? readFile(file, "utf8").then((t) => loadImage(Buffer.from(sizedSvg(t)))) : loadImage(file),
    );
  }
  return images.get(src);
}

export const fileName = (key) => key.replace(/[^A-Za-z0-9-]+/g, "__");

const results = [];
const startup = Math.round(performance.now() - T0);
for (const key of keys) {
  const render = async () => {
    const scene = sceneFor(project, key);
    for (const f of needs(scene.nodes).fonts) await ensureFont(f);
    const stage = await buildStage(Konva, scene, load);
    const tree = treeOf(stage);
    const png = await encode(stage.toCanvas({ pixelRatio: 1 }));
    stage.destroy();
    return { tree, png };
  };
  const start = performance.now();
  const { tree, png } = await render();
  const ms = Math.round(performance.now() - start);
  const warm = [];
  for (let i = 0; i < REPEAT; i++) {
    const t = performance.now();
    await render();
    warm.push(performance.now() - t);
  }
  const name = fileName(key);
  await writeFile(path.join(OUT, `${name}.${BACKEND}.png`), png);
  await writeFile(path.join(OUT, `${name}.${BACKEND}.json`), JSON.stringify(tree, null, 1));
  warm.sort((a, b) => a - b);
  results.push({ key, name, ms, warm: warm.length ? Math.round(warm[warm.length >> 1]) : null });
}
console.log(JSON.stringify({ backend: BACKEND, startup, rss: Math.round(process.memoryUsage().rss / 2 ** 20), results }));
