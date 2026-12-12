// SPIKE, throwaway. The ONLY place a layer's picture is described. Each layer type is a pure
// function from the layer model to a tree of plain data: { className, attrs, children }.
// Two small interpreters turn the tree into Konva nodes: SpecNode.jsx (react-konva, the editor
// and the Chrome render) and build-node.js (Node). Neither knows what a Polaroid is.
//
// Attributes are Konva's own, plus three the interpreters resolve the same way via `finish`:
//   src: "path"            an Image's picture, loaded by the interpreter
//   crop: "cover"          crop the picture to the node's aspect ratio, centred
//   filters: ["HSL"]       Konva filter names; the node is cached so they apply
//   anchor: "center"       offset the node by half its measured size (text height depends on wrapping)
import { CARD, FONT, SIZE, polaroidBox, vignetteStops } from "./scene.js";

function placement(layer) {
  return {
    id: layer.id,
    x: layer.left,
    y: layer.top,
    rotation: layer.angle ?? 0,
    scaleX: layer.scale ?? 1,
    scaleY: layer.scale ?? 1,
    opacity: layer.opacity ?? 1,
    globalCompositeOperation: layer.blend ?? "source-over",
    visible: !layer.hidden,
  };
}

const TYPES = {
  text: (layer) => ({
    className: "Text",
    attrs: {
      ...placement(layer),
      anchor: "center",
      text: layer.text,
      width: layer.width,
      fontFamily: FONT,
      fontSize: layer.fontSize,
      fill: layer.fill,
      align: "center",
      lineHeight: 1.16,
      shadowEnabled: !!layer.shadow,
      shadowColor: "rgba(0,0,0,0.55)",
      shadowBlur: 18,
      shadowOffset: { x: 4, y: 6 },
    },
  }),

  polaroid: (layer) => {
    const { pad, side, height, captionTop, captionHeight } = polaroidBox();
    return {
      className: "Group",
      attrs: { ...placement(layer), offsetX: CARD / 2, offsetY: height / 2 },
      children: [
        { className: "Rect", attrs: { width: CARD, height, fill: "#fbfaf6", shadowColor: "rgba(0,0,0,0.45)", shadowBlur: 28, shadowOffset: { x: 6, y: 12 } } },
        {
          className: "Image",
          attrs: {
            src: layer.image, crop: "cover", x: pad, y: pad, width: side, height: side,
            filters: layer.saturation ? ["HSL"] : [], saturation: layer.saturation ?? 0,
          },
        },
        {
          className: "Text",
          attrs: {
            x: pad, y: captionTop, width: side, height: captionHeight, text: layer.caption ?? "",
            fontFamily: FONT, fontSize: CARD * 0.1, fill: "#2b2622", align: "center", verticalAlign: "middle",
          },
        },
      ],
    };
  },

  sticker: (layer) => ({
    className: "Image",
    attrs: { ...placement(layer), src: layer.src, width: 400, height: 400, offsetX: 200, offsetY: 200 },
  }),

  vignette: (layer) => ({
    className: "Rect",
    attrs: {
      id: layer.id,
      width: SIZE,
      height: SIZE,
      visible: !layer.hidden,
      opacity: layer.opacity ?? 1,
      globalCompositeOperation: layer.blend,
      locked: true, // not draggable or selectable in the editor
      fillRadialGradientStartPoint: { x: SIZE / 2, y: SIZE / 2 },
      fillRadialGradientStartRadius: SIZE * 0.25,
      fillRadialGradientEndPoint: { x: SIZE / 2, y: SIZE / 2 },
      fillRadialGradientEndRadius: SIZE * 0.75,
      fillRadialGradientColorStops: vignetteStops(layer.strength),
    },
  }),
};

export function describeLayer(layer) {
  const describe = TYPES[layer.type];
  if (!describe) throw new Error(`unknown layer type ${layer.type}`);
  return describe(layer);
}

/** The whole picture, bottom first: the mockup, then each layer. */
export function describeScene(scene) {
  return [
    { className: "Image", attrs: { id: "background", src: scene.background, width: SIZE, height: SIZE, locked: true } },
    ...scene.layers.map(describeLayer),
  ];
}

/** Every picture a scene needs, so a renderer can wait for them all. */
export function sourcesOf(nodes) {
  return nodes.flatMap((n) => [...(n.attrs.src ? [n.attrs.src] : []), ...sourcesOf(n.children ?? [])]);
}

const OWN = new Set(["src", "crop", "filters", "anchor", "locked"]);

/** The attrs Konva itself understands (the interpreter-only ones taken out). */
export function konvaAttrs(attrs) {
  return Object.fromEntries(Object.entries(attrs).filter(([k]) => !OWN.has(k)));
}

/** The steps that need a live node: shared by both interpreters, so they can't resolve them differently. */
export function finish(Konva, node, attrs, image) {
  if (image) {
    node.image(image);
    if (attrs.crop === "cover") {
      const want = attrs.width / attrs.height;
      const w = Math.min(image.width, image.height * want);
      const h = w / want;
      node.crop({ x: (image.width - w) / 2, y: (image.height - h) / 2, width: w, height: h });
    }
  }
  if (attrs.anchor === "center") {
    node.offsetX(node.width() / 2);
    node.offsetY(node.height() / 2);
  }
  const filters = (attrs.filters ?? []).map((name) => Konva.Filters[name]);
  node.filters(filters);
  if (filters.length && (!("image" in node) || node.image())) node.cache();
  else node.clearCache();
}

/** The built Konva tree as plain data, for the parity test's exact comparison of the interpreters.
 *  Leaves out what only the editor adds (event wiring) and rounds float noise. */
export function treeOf(Konva, stage) {
  const filterName = (f) => Object.keys(Konva.Filters).find((k) => Konva.Filters[k] === f) ?? "?";
  const EDITOR_ONLY = new Set(["listening", "draggable"]);
  const round = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
  const walk = (n) => ({
    className: n.className,
    attrs: Object.fromEntries(
      Object.entries(n.attrs).filter(([k]) => !EDITOR_ONLY.has(k) && k !== "image" && k !== "container")
        .map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, round(b)])) : Array.isArray(v) ? v.map((x) => (typeof x === "function" ? filterName(x) : round(x))) : round(v)])
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    image: n.image?.() ? [n.image().width, n.image().height] : undefined,
    children: n.getChildren?.().map(walk) ?? [],
  });
  return stage.getLayers()[0].getChildren().map(walk);
}
