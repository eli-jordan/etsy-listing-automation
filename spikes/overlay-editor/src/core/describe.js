// SPIKE, throwaway. The ONLY place a resolved element's picture is described: a pure function from
// the element to plain data { className, attrs, children }. Two interpreters turn that into Konva
// nodes: SpecNode.jsx (react-konva: the editor and the Chrome render) and build.js (Node, and the
// browser's thumbnails and exports). Neither knows what a Polaroid or a badge is.
//
// Interpreter-only attrs, resolved the same way by `finish`:
//   src          an Image's picture, loaded by the interpreter (SVG rasterised at SVG_SIZE)
//   fit          "cover" (crop to the box, at focusX/focusY) or "contain" (shrink into the box)
//   anchor       "center": offset a Text by half its measured size (height depends on wrapping)
//   locked       not selectable or draggable in the editor
import { fontWeightOf } from "./resolve.js";

export const SVG_SIZE = 1024;

function placement(el) {
  return {
    id: el.id,
    name: el.id.includes("/") ? el.id.split("/").pop() : el.id,
    x: el.x,
    y: el.y,
    rotation: el.rotation ?? 0,
    scaleX: el.scaleX ?? 1,
    scaleY: el.scaleY ?? 1,
    opacity: el.opacity ?? 1,
    visible: el.visible !== false,
  };
}

function shadow(strength, size = 1) {
  if (!strength) return { shadowEnabled: false };
  return {
    shadowEnabled: true,
    shadowColor: "#000000",
    shadowOpacity: Math.min(1, 0.6 * strength),
    shadowBlur: 26 * size,
    shadowOffset: { x: 5 * size, y: 11 * size },
  };
}

/** An SVG arc of the given length bending through `degrees`, centred on the origin. */
export function arcPath(length, degrees) {
  const theta = (Math.min(Math.abs(degrees), 340) * Math.PI) / 180;
  const r = length / theta;
  const sag = r * (1 - Math.cos(theta / 2));
  const up = degrees > 0 ? 1 : -1;
  const pt = (phi) => [r * Math.sin(phi), up * (r * (1 - Math.cos(phi)) - sag / 2)];
  // The path runs on past the nominal arc (same circle), so text longer than the box still draws
  // (TextPath drops glyphs past the end); the text is centred on the path either way.
  const span = Math.min(theta * 3, Math.PI * 1.9);
  const [x1, y1] = pt(-span / 2);
  const [x2, y2] = pt(span / 2);
  const f = (v) => Math.round(v * 100) / 100;
  return `M ${f(x1)} ${f(y1)} A ${f(r)} ${f(r)} 0 ${span > Math.PI ? 1 : 0} ${up > 0 ? 1 : 0} ${f(x2)} ${f(y2)}`;
}

function describeText(el) {
  const common = {
    ...placement(el),
    text: el.text,
    fontFamily: el.fontFamily,
    fontStyle: fontWeightOf(el) === 700 ? "bold" : "normal",
    fontSize: el.fontSize,
    fill: el.fill,
    letterSpacing: el.letterSpacing ?? 0,
    ...shadow(el.shadow, el.fontSize / 120),
    ...(el.outline
      ? { stroke: el.outlineColour ?? "#ffffff", strokeWidth: el.outline * el.fontSize * 0.14, fillAfterStrokeEnabled: true, lineJoin: "round" }
      : {}),
  };
  if (Math.abs(el.arc ?? 0) >= 1) {
    return { className: "TextPath", attrs: { ...common, data: arcPath(el.width, el.arc), align: "center", textBaseline: "middle" } };
  }
  return {
    className: "Text",
    attrs: { ...common, anchor: "center", width: el.width, align: el.align ?? "center", lineHeight: el.lineHeight ?? 1.15, wrap: "word" },
  };
}

function placeholder(el) {
  return {
    className: "Rect",
    attrs: {
      ...placement(el),
      width: el.width,
      height: el.height,
      offsetX: el.width / 2,
      offsetY: el.height / 2,
      fill: "#e7e4de",
      stroke: "#b9b3a8",
      strokeWidth: Math.max(2, el.width / 120),
      dash: [el.width / 30, el.width / 40],
      cornerRadius: el.cornerRadius ?? 0,
    },
  };
}

const TYPES = {
  text: describeText,

  image: (el, opts) => {
    if (!el.src) return opts.placeholders ? placeholder(el) : null;
    return {
      className: "Image",
      attrs: {
        ...placement(el),
        src: el.src,
        width: el.width,
        height: el.height,
        offsetX: el.width / 2,
        offsetY: el.height / 2,
        fit: el.fit ?? "cover",
        focusX: el.focusX ?? 0.5,
        focusY: el.focusY ?? 0.5,
        cornerRadius: el.cornerRadius ?? 0,
        ...shadow(el.shadow, Math.max(el.width, el.height) / 600),
      },
    };
  },

  art: (el, opts) => {
    if (!el.src) return opts.placeholders ? placeholder(el) : null;
    return {
      className: "Image",
      attrs: {
        ...placement(el),
        src: el.src,
        width: el.width,
        height: el.height,
        offsetX: el.width / 2,
        offsetY: el.height / 2,
        fit: "contain",
        ...shadow(el.shadow, el.width / 600),
      },
    };
  },

  shape: (el) => {
    const paint = {
      fill: el.fill,
      ...(el.strokeWidth ? { stroke: el.stroke, strokeWidth: el.strokeWidth } : {}),
      ...shadow(el.shadow, Math.max(el.width, el.height) / 600),
    };
    if (el.shape === "ellipse") {
      return { className: "Ellipse", attrs: { ...placement(el), radiusX: el.width / 2, radiusY: el.height / 2, ...paint } };
    }
    const w = el.width / 2;
    const h = el.height / 2;
    if (el.shape === "line") {
      // A straight stroke across the box; the box's height only gives the handles room.
      return {
        className: "Line",
        attrs: { ...placement(el), points: [-w, 0, w, 0], stroke: el.stroke, strokeWidth: Math.max(1, el.strokeWidth || 1), lineCap: "round", hitStrokeWidth: Math.max(24, el.strokeWidth || 1), ...shadow(el.shadow, el.width / 600) },
      };
    }
    if (el.shape === "triangle") return { className: "Line", attrs: { ...placement(el), points: [0, -h, w, h, -w, h], closed: true, lineJoin: "round", ...paint } };
    if (el.shape === "star") {
      const points = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const k = i % 2 ? 0.45 : 1;
        points.push(Math.round(Math.cos(a) * w * k * 100) / 100, Math.round(Math.sin(a) * h * k * 100) / 100);
      }
      return { className: "Line", attrs: { ...placement(el), points, closed: true, lineJoin: "round", ...paint } };
    }
    return {
      className: "Rect",
      attrs: { ...placement(el), width: el.width, height: el.height, offsetX: el.width / 2, offsetY: el.height / 2, cornerRadius: el.cornerRadius ?? 0, ...paint },
    };
  },

  group: (el, opts) => ({
    className: "Group",
    attrs: {
      id: el.id,
      name: el.id,
      x: el.x,
      y: el.y,
      rotation: el.rotation,
      scaleX: el.scale,
      scaleY: el.scale,
      offsetX: el.width / 2,
      offsetY: el.height / 2,
      ...(el.visible === false && { visible: false }),
    },
    children: el.children.map((c) => describeElement(c, opts)).filter(Boolean),
  }),
};

export function describeElement(el, opts = {}) {
  const describe = TYPES[el.type];
  if (!describe) throw new Error(`unknown element type ${el.type}`);
  return describe(el, opts);
}

/** The whole picture, bottom first: the base image (if any), then each resolved node. */
export function describeScene({ background, size, nodes }, opts = {}) {
  return [
    ...(background
      ? [{ className: "Image", attrs: { id: "background", name: "background", src: background, width: size.width, height: size.height, locked: true } }]
      : []),
    ...nodes.map((n) => describeElement(n, opts)).filter(Boolean),
  ];
}

export function sourcesOf(specs) {
  return specs.flatMap((n) => [...(n.attrs.src ? [n.attrs.src] : []), ...sourcesOf(n.children ?? [])]);
}

const OWN = new Set(["src", "fit", "focusX", "focusY", "anchor", "locked"]);

export function konvaAttrs(attrs) {
  return Object.fromEntries(Object.entries(attrs).filter(([k]) => !OWN.has(k)));
}

/** The steps that need a live node, shared by both interpreters. */
export function finish(Konva, node, attrs, image) {
  if (image && node.image) {
    node.image(image);
    const iw = image.width;
    const ih = image.height;
    if (attrs.fit === "cover") {
      const want = attrs.width / attrs.height;
      const w = Math.min(iw, ih * want);
      const h = w / want;
      node.crop({ x: (iw - w) * (attrs.focusX ?? 0.5), y: (ih - h) * (attrs.focusY ?? 0.5), width: w, height: h });
      node.width(attrs.width);
      node.height(attrs.height);
      node.offsetX(attrs.width / 2);
      node.offsetY(attrs.height / 2);
    } else if (attrs.fit === "contain") {
      const k = Math.min(attrs.width / iw, attrs.height / ih);
      node.crop({ x: 0, y: 0, width: iw, height: ih });
      node.width(iw * k);
      node.height(ih * k);
      node.offsetX((iw * k) / 2);
      node.offsetY((ih * k) / 2);
    }
  }
  if (attrs.anchor === "center") {
    node.offsetX(node.width() / 2);
    node.offsetY(node.height() / 2);
  }
}

/** The built tree as plain data, for the parity test's exact comparison of the two interpreters. */
export function treeOf(stage) {
  const EDITOR_ONLY = new Set(["listening", "draggable", "image", "container"]);
  const round = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
  const clean = (v) =>
    Array.isArray(v) ? v.map(round) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, round(b)])) : round(v);
  const walk = (n) => ({
    className: n.className,
    attrs: Object.fromEntries(
      Object.entries(n.attrs)
        .filter(([k]) => !EDITOR_ONLY.has(k))
        .map(([k, v]) => [k, clean(v)])
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
    image: n.image?.() ? [n.image().width, n.image().height] : undefined,
    children: n.getChildren?.().map(walk) ?? [],
  });
  return stage.getLayers()[0].getChildren().map(walk);
}

/** SVG files are rasterised at a fixed size on both sides, so Node and Chrome draw the same pixels. */
export function sizedSvg(svgText) {
  return svgText.replace(/<svg\b([^>]*)>/, (m, attrs) => {
    const cleaned = attrs.replace(/\s(width|height)="[^"]*"/g, "");
    return `<svg${cleaned} width="${SVG_SIZE}" height="${SVG_SIZE}">`;
  });
}
