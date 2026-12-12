// SPIKE, throwaway. Render saved images with Konva's Node build on @napi-rs/canvas (Skia), from the
// same project file, fonts and pictures the editor uses.
//   node render-node.mjs [out/parity] [key ...]     every image with overlays when no keys are given
// Prints [{key, name, ms}] as JSON; writes <dir>/<name>.node.png and <dir>/<name>.node.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { GlobalFonts, loadImage } from "@napi-rs/canvas";
import "konva/napi-backend";
import Konva from "konva";
import { buildStage } from "./src/core/build.js";
import { sizedSvg, treeOf } from "./src/core/describe.js";
import { needs } from "./src/core/resolve.js";
import { keysWithOverlays, sceneFor } from "./src/core/scenes.js";
import { CACHE, fontFile } from "./server/fonts-cache.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const [outArg = "out/parity", ...keyArgs] = process.argv.slice(2);
const OUT = path.join(HERE, outArg);
await mkdir(OUT, { recursive: true });

const project = JSON.parse(await readFile(path.join(CACHE, "project.json"), "utf8"));
const keys = keyArgs.length ? keyArgs : keysWithOverlays(project);

const fonts = new Set();
async function ensureFont({ family, weight }) {
  const { file } = await fontFile(family, weight);
  if (fonts.has(file)) return;
  fonts.add(file);
  GlobalFonts.registerFromPath(file, family);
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
for (const key of keys) {
  const start = performance.now();
  const scene = sceneFor(project, key);
  for (const f of needs(scene.nodes).fonts) await ensureFont(f);
  const stage = await buildStage(Konva, scene, load);
  const tree = treeOf(stage);
  const png = await stage.toCanvas({ pixelRatio: 1 }).encode("png");
  stage.destroy();
  const name = fileName(key);
  await writeFile(path.join(OUT, `${name}.node.png`), png);
  await writeFile(path.join(OUT, `${name}.node.json`), JSON.stringify(tree, null, 1));
  results.push({ key, name, ms: Math.round(performance.now() - start) });
}
console.log(JSON.stringify(results));
