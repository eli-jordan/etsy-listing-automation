// SPIKE, throwaway. Render the scene with Fabric's node build (node-canvas, Cairo) and time it.
//   node render-node.mjs [warm-runs] [out.png]
import { performance } from "node:perf_hooks";
const t0 = performance.now();
const { readFile, writeFile } = await import("node:fs/promises");
const path = await import("node:path");
const { pathToFileURL } = await import("node:url");
const { registerFont } = await import("canvas");
const fabric = await import("fabric/node");
const { SCENE, SIZE, FONT, buildScene } = await import("./layers.mjs");
const tImport = performance.now();

const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
registerFont(path.join(here, "assets/GochiHand-Regular.ttf"), { family: FONT });
const env = {
  fabric,
  url: (p) => pathToFileURL(path.join(here, p)).href,
  text: (p) => readFile(path.join(here, p), "utf8"),
};

async function renderOnce() {
  const t = { start: performance.now() };
  const canvas = new fabric.StaticCanvas(null, { width: SIZE, height: SIZE, enableRetinaScaling: false });
  await buildScene(env, canvas, SCENE);
  t.built = performance.now();
  const png = canvas.getNodeCanvas().toBuffer("image/png", { compressionLevel: Number(process.env.PNG_LEVEL ?? 6) });
  t.encoded = performance.now();
  canvas.dispose();
  return { png, build: t.built - t.start, encode: t.encoded - t.built, total: t.encoded - t.start };
}

const warm = Number(process.argv[2] ?? 5);
const out = process.argv[3] ?? "out/node.png";
const first = await renderOnce();
await writeFile(path.join(here, out), first.png);
const runs = [];
for (let i = 0; i < warm; i++) runs.push(await renderOnce());
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log(
  JSON.stringify({
    engine: "node-canvas (Cairo)",
    importMs: Math.round(tImport - t0),
    firstMs: Math.round(first.total),
    warmMedianMs: warm ? Math.round(median(runs.map((r) => r.total))) : null,
    warmBuildMs: warm ? Math.round(median(runs.map((r) => r.build))) : null,
    warmEncodeMs: warm ? Math.round(median(runs.map((r) => r.encode))) : null,
    pngBytes: first.png.length,
  }),
);
