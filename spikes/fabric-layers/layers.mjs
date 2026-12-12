// SPIKE, throwaway. One declarative layer model (what listing.yaml would hold) turned into
// Fabric objects. The editor (browser), render-node.mjs (node-canvas/Cairo) and render.html
// (Playwright Chromium/Skia) all build the picture from this one module.

export const SIZE = 2048;
export const FONT = "Gochi Hand";

/** The scene the spike edits and renders. Positions are 2048-px canvas pixels, centre-origin. */
export const SCENE = {
  background: "assets/mockup.png",
  layers: [
    { id: "vignette", type: "vignette", strength: 0.6, blend: "multiply", opacity: 1 },
    {
      id: "title",
      type: "text",
      text: "Your pet, hand drawn",
      left: 560,
      top: 210,
      angle: -4,
      scale: 1,
      width: 900,
      fontSize: 118,
      fill: "#fff7ea",
      shadow: true,
      blend: "source-over",
      opacity: 1,
    },
    {
      id: "polaroid",
      type: "polaroid",
      image: "assets/photo.jpg",
      caption: "Bear",
      left: 1620,
      top: 1560,
      angle: 6,
      scale: 1,
      saturation: 0,
      blend: "source-over",
      opacity: 1,
    },
    {
      id: "sticker",
      type: "sticker",
      src: "assets/sticker.svg",
      left: 1760,
      top: 300,
      angle: 12,
      scale: 0.9,
      blend: "source-over",
      opacity: 1,
    },
  ],
};

export const BLENDS = ["source-over", "multiply", "screen", "overlay", "soft-light", "darken", "lighten", "color-burn", "difference"];

const CARD = 580; // the Polaroid card's width at scale 1, as core/overlays/polaroid.py draws it

/** `env` = { fabric, url(path) -> what FabricImage.fromURL takes, text(path) -> Promise<string> } */
export async function buildLayer(env, layer) {
  const { fabric } = env;
  const common = {
    left: layer.left ?? SIZE / 2,
    top: layer.top ?? SIZE / 2,
    angle: layer.angle ?? 0,
    scaleX: layer.scale ?? 1,
    scaleY: layer.scale ?? 1,
    originX: "center",
    originY: "center",
    opacity: layer.opacity ?? 1,
    globalCompositeOperation: layer.blend ?? "source-over",
    visible: !layer.hidden,
  };
  let obj;
  switch (layer.type) {
    case "text":
      obj = new fabric.Textbox(layer.text, {
        width: layer.width,
        fontFamily: FONT,
        fontSize: layer.fontSize,
        fill: layer.fill,
        textAlign: "center",
        shadow: layer.shadow
          ? new fabric.Shadow({ color: "rgba(0,0,0,0.55)", blur: 18, offsetX: 4, offsetY: 6 })
          : null,
      });
      break;
    case "polaroid": {
      const pad = CARD * 0.05;
      const side = CARD - 2 * pad;
      const card = new fabric.Rect({
        width: CARD,
        height: CARD * 1.2,
        fill: "#fbfaf6",
        originX: "center",
        originY: "center",
      });
      const photo = await fabric.FabricImage.fromURL(env.url(layer.image));
      const w = photo.width;
      const h = photo.height;
      const crop = Math.min(w, h);
      photo.set({
        cropX: (w - crop) / 2,
        cropY: (h - crop) / 2,
        width: crop,
        height: crop,
        scaleX: side / crop,
        scaleY: side / crop,
        originX: "center",
        originY: "center",
        top: -CARD * 0.6 + pad + side / 2,
      });
      if (layer.saturation) {
        photo.filters = [new fabric.filters.Saturation({ saturation: layer.saturation })];
        photo.applyFilters();
      }
      const caption = new fabric.Textbox(layer.caption ?? "", {
        width: side,
        fontFamily: FONT,
        fontSize: CARD * 0.1,
        fill: "#2b2622",
        textAlign: "center",
        originX: "center",
        originY: "center",
        top: -CARD * 0.6 + pad + side + (CARD * 1.2 - pad - side - pad) / 2,
      });
      obj = new fabric.Group([card, photo, caption], {
        shadow: new fabric.Shadow({ color: "rgba(0,0,0,0.45)", blur: 28, offsetX: 6, offsetY: 12 }),
      });
      break;
    }
    case "sticker": {
      const { objects, options } = await fabric.loadSVGFromString(await env.text(layer.src));
      obj = fabric.util.groupSVGElements(objects.filter(Boolean), options);
      break;
    }
    case "vignette":
      obj = new fabric.Rect({
        width: SIZE,
        height: SIZE,
        selectable: false,
        fill: new fabric.Gradient({
          type: "radial",
          coords: { x1: SIZE / 2, y1: SIZE / 2, r1: SIZE * 0.25, x2: SIZE / 2, y2: SIZE / 2, r2: SIZE * 0.75 },
          colorStops: [
            { offset: 0, color: "rgba(255,255,255,1)" },
            { offset: 1, color: `rgba(${Math.round(255 * (1 - layer.strength))},${Math.round(230 * (1 - layer.strength))},${Math.round(200 * (1 - layer.strength))},1)` },
          ],
        }),
      });
      Object.assign(common, { left: SIZE / 2, top: SIZE / 2, angle: 0, scaleX: 1, scaleY: 1 });
      break;
    default:
      throw new Error(`unknown layer type ${layer.type}`);
  }
  obj.set(common);
  obj.layerId = layer.id;
  return obj;
}

/** Background, then every layer in paint order, onto `canvas` (a Fabric StaticCanvas or Canvas). */
export async function buildScene(env, canvas, scene) {
  const bg = await env.fabric.FabricImage.fromURL(env.url(scene.background));
  bg.set({ left: 0, top: 0, originX: "left", originY: "top", selectable: false, evented: false });
  bg.layerId = "background";
  canvas.add(bg);
  for (const layer of scene.layers) canvas.add(await buildLayer(env, layer));
  canvas.renderAll();
}

/** What a drag, rotate or resize in the editor writes back to the layer model. */
export function readBack(obj, layer) {
  if (layer.type === "vignette") return layer;
  return {
    ...layer,
    left: Math.round(obj.left),
    top: Math.round(obj.top),
    angle: Math.round(obj.angle * 10) / 10,
    scale: Math.round(obj.scaleX * 1000) / 1000,
  };
}
