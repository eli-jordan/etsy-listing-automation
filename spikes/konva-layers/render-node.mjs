// SPIKE, throwaway. Render scenes with Konva's Node build on @napi-rs/canvas (Skia).
//   node render-node.mjs [warm-runs] [out.png]      time the default scene
//   node render-node.mjs --fixtures out/parity       render every fixture to <dir>/<name>.node.png
import { performance } from "node:perf_hooks";
const t0 = performance.now();
const { mkdir, writeFile } = await import("node:fs/promises");
const path = await import("node:path");
const { GlobalFonts, loadImage } = await import("@napi-rs/canvas");
await import("konva/napi-backend"); // sets the canvas backend
const { default: Konva } = await import("konva"); // adds shapes and filters to the same object
const { SCENE, SIZE, FONT } = await import("./src/scene.js");
const { describeScene, treeOf } = await import("./src/describe.js");
const { build } = await import("./src/build-node.js");
const { FIXTURES } = await import("./src/fixtures.js");
const tImport = performance.now();

const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
GlobalFonts.registerFromPath(path.join(here, "public/assets/GochiHand-Regular.ttf"), FONT);
const cache = new Map();
const load = (src) => {
  if (!cache.has(src)) cache.set(src, loadImage(path.join(here, "public", src)));
  return cache.get(src);
};

async function renderOnce(scene) {
  const start = performance.now();
  const stage = new Konva.Stage({ width: SIZE, height: SIZE });
  const layer = new Konva.Layer();
  stage.add(layer);
  for (const spec of describeScene(scene)) layer.add(await build(Konva, spec, load));
  const tree = treeOf(Konva, stage);
  const canvas = stage.toCanvas({ pixelRatio: 1 });
  const built = performance.now();
  const png = await canvas.encode("png");
  const encoded = performance.now();
  stage.destroy();
  return { png, tree, build: built - start, encode: encoded - built, total: encoded - start };
}

if (process.argv[2] === "--fixtures") {
  const dir = path.join(here, process.argv[3] ?? "out/parity");
  await mkdir(dir, { recursive: true });
  for (const [name, scene] of Object.entries(FIXTURES)) {
    const { png, tree } = await renderOnce(scene);
    await writeFile(path.join(dir, `${name}.node.png`), png);
    await writeFile(path.join(dir, `${name}.node.json`), JSON.stringify(tree, null, 1));
  }
  console.log(JSON.stringify(Object.keys(FIXTURES)));
} else {
  const warm = Number(process.argv[2] ?? 5);
  const out = process.argv[3] ?? "out/node.png";
  const first = await renderOnce(SCENE);
  await writeFile(path.join(here, out), first.png);
  const runs = [];
  for (let i = 0; i < warm; i++) runs.push(await renderOnce(SCENE));
  const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  console.log(JSON.stringify({
    engine: "konva/napi-backend (@napi-rs/canvas, Skia)",
    importMs: Math.round(tImport - t0), firstMs: Math.round(first.total),
    warmMedianMs: warm ? Math.round(median(runs.map((r) => r.total))) : null,
    warmBuildMs: warm ? Math.round(median(runs.map((r) => r.build))) : null,
    warmEncodeMs: warm ? Math.round(median(runs.map((r) => r.encode))) : null,
    pngBytes: first.png.length,
  }));
}
