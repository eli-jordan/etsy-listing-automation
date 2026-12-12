// SPIKE, throwaway. Render the scene with Konva's Node build on @napi-rs/canvas (Skia) and time it.
//   node render-node.mjs [warm-runs] [out.png]
// react-konva needs a DOM, so Node builds the nodes imperatively from the same model and geometry.
import { performance } from "node:perf_hooks";
const t0 = performance.now();
const { writeFile } = await import("node:fs/promises");
const path = await import("node:path");
const { GlobalFonts, loadImage } = await import("@napi-rs/canvas");
await import("konva/napi-backend"); // sets the canvas backend
const { default: Konva } = await import("konva"); // adds shapes and filters to the same object
const { SCENE, SIZE, FONT, CARD, polaroidBox, vignetteStops } = await import("./src/scene.js");
const tImport = performance.now();

const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const asset = (p) => path.join(here, "public", p);
GlobalFonts.registerFromPath(asset("assets/GochiHand-Regular.ttf"), FONT);

async function buildLayer(layer) {
  const common = {
    id: layer.id, x: layer.left, y: layer.top, rotation: layer.angle ?? 0,
    scaleX: layer.scale ?? 1, scaleY: layer.scale ?? 1, opacity: layer.opacity ?? 1,
    globalCompositeOperation: layer.blend ?? "source-over", visible: !layer.hidden,
  };
  switch (layer.type) {
    case "text": {
      const t = new Konva.Text({ ...common, text: layer.text, width: layer.width, offsetX: layer.width / 2, fontFamily: FONT,
        fontSize: layer.fontSize, fill: layer.fill, align: "center", lineHeight: 1.16, shadowEnabled: !!layer.shadow,
        shadowColor: "rgba(0,0,0,0.55)", shadowBlur: 18, shadowOffset: { x: 4, y: 6 } });
      t.offsetY(t.height() / 2);
      return t;
    }
    case "polaroid": {
      const { pad, side, height, captionTop, captionHeight } = polaroidBox();
      const g = new Konva.Group({ ...common, offsetX: CARD / 2, offsetY: height / 2 });
      g.add(new Konva.Rect({ width: CARD, height, fill: "#fbfaf6", shadowColor: "rgba(0,0,0,0.45)", shadowBlur: 28, shadowOffset: { x: 6, y: 12 } }));
      const photo = await loadImage(asset(layer.image));
      const s = Math.min(photo.width, photo.height);
      const img = new Konva.Image({ image: photo, x: pad, y: pad, width: side, height: side,
        crop: { x: (photo.width - s) / 2, y: (photo.height - s) / 2, width: s, height: s } });
      if (layer.saturation) { img.filters([Konva.Filters.HSL]); img.saturation(layer.saturation); img.cache(); }
      g.add(img);
      g.add(new Konva.Text({ x: pad, y: captionTop, width: side, height: captionHeight, text: layer.caption ?? "", fontFamily: FONT,
        fontSize: CARD * 0.1, fill: "#2b2622", align: "center", verticalAlign: "middle" }));
      return g;
    }
    case "sticker":
      return new Konva.Image({ ...common, image: await loadImage(asset(layer.src)), width: 400, height: 400, offsetX: 200, offsetY: 200 });
    case "vignette":
      return new Konva.Rect({ id: layer.id, width: SIZE, height: SIZE, visible: !layer.hidden, opacity: layer.opacity ?? 1,
        globalCompositeOperation: layer.blend, fillRadialGradientStartPoint: { x: SIZE / 2, y: SIZE / 2 },
        fillRadialGradientStartRadius: SIZE * 0.25, fillRadialGradientEndPoint: { x: SIZE / 2, y: SIZE / 2 },
        fillRadialGradientEndRadius: SIZE * 0.75, fillRadialGradientColorStops: vignetteStops(layer.strength) });
  }
  throw new Error(`unknown layer type ${layer.type}`);
}

async function renderOnce() {
  const start = performance.now();
  const stage = new Konva.Stage({ width: SIZE, height: SIZE });
  const layer = new Konva.Layer();
  stage.add(layer);
  layer.add(new Konva.Image({ image: await loadImage(asset(SCENE.background)), width: SIZE, height: SIZE }));
  for (const l of SCENE.layers) layer.add(await buildLayer(l));
  const canvas = stage.toCanvas({ pixelRatio: 1 });
  const built = performance.now();
  const png = await canvas.encode("png");
  const encoded = performance.now();
  stage.destroy();
  return { png, build: built - start, encode: encoded - built, total: encoded - start };
}

const warm = Number(process.argv[2] ?? 5);
const out = process.argv[3] ?? "out/node.png";
const first = await renderOnce();
await writeFile(path.join(here, out), first.png);
const runs = [];
for (let i = 0; i < warm; i++) runs.push(await renderOnce());
const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log(JSON.stringify({
  engine: "konva/napi-backend (@napi-rs/canvas, Skia)",
  importMs: Math.round(tImport - t0), firstMs: Math.round(first.total),
  warmMedianMs: warm ? Math.round(median(runs.map((r) => r.total))) : null,
  warmBuildMs: warm ? Math.round(median(runs.map((r) => r.build))) : null,
  warmEncodeMs: warm ? Math.round(median(runs.map((r) => r.encode))) : null,
  pngBytes: first.png.length,
}));
