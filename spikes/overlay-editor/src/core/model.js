// SPIKE, throwaway. The overlay model: plain data, shared by the editor, the browser renderer and
// the Node renderer. Nothing here knows about React or Konva.
//
// An image holds a list of top-level nodes, bottom first. A node is either an element
//   { id, type: "text" | "image" | "shape" | "art", x, y, rotation, scaleX, scaleY, opacity, visible, ...props }
// (x, y is the element's centre) or a linked preset instance
//   { id, type: "instance", preset, x, y, rotation, scale, values: { variable: expression } }.
// A preset is { id, name, category, width, height, elements, variables }. Its elements use the same
// shape as above, in the preset's own frame (0..width, 0..height).
//
// Every attribute in ATTRS holds a literal or exactly one reference, e.g. rotation: "{var.tilt}";
// `text` is a template with inline references (see refs.js). A variable is
// { name, label, kind, default } and a listing field { name, label, kind, value }; defaults, values
// and instance values are literals or expressions of the variable's kind.

export const SIZE = 2048;

let counter = 0;
export const uid = (prefix = "el") =>
  `${prefix}_${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Variable and field kinds: the reference types. */
export const KINDS = {
  text: { label: "Text" },
  number: { label: "Number" },
  colour: { label: "Colour" },
  image: { label: "Image" },
  font: { label: "Font" },
  visible: { label: "Show / hide" },
};

export const KIND_DEFAULTS = { text: "", number: 0, colour: "#1f1d1a", image: null, font: "Montserrat", visible: true };

export const SHAPES = [
  { value: "rect", label: "Rectangle" },
  { value: "ellipse", label: "Ellipse" },
  { value: "line", label: "Line" },
  { value: "triangle", label: "Triangle" },
  { value: "star", label: "Star" },
];

// One attribute: { key, label, kind, control, section, default, factor?, unit?, min?, max?, step?,
// options?, when?(resolvedEl) }. `factor` scales what the panel shows (and a bound variable holds)
// to what the element stores: opacity 80 % is stored as 0.8.
const n = (key, label, extra = {}) => ({ key, label, kind: "number", control: "slider", default: 0, ...extra });
const LAYOUT = (size) => [
  n("x", "X", { control: "number", section: "Layout", unit: "px" }),
  n("y", "Y", { control: "number", section: "Layout", unit: "px" }),
  ...size,
  n("rotation", "Rotation", { section: "Layout", min: -180, max: 180, unit: "°" }),
  n("scaleX", "Scale ↔", { control: "number", section: "Layout", factor: 100, unit: "%", default: 1 }),
  n("scaleY", "Scale ↕", { control: "number", section: "Layout", factor: 100, unit: "%", default: 1 }),
];
const BOX = [n("width", "Width", { control: "number", section: "Layout", unit: "px", default: 100 }), n("height", "Height", { control: "number", section: "Layout", unit: "px", default: 100 })];
const EFFECTS = [
  n("opacity", "Opacity", { section: "Effects", min: 0, max: 100, factor: 100, unit: "%", default: 1 }),
  n("shadow", "Shadow", { section: "Effects", min: 0, max: 100, factor: 100, unit: "%" }),
  { key: "visible", label: "Visible", kind: "visible", control: "toggle", section: "Effects", default: true },
];
const isRect = (el) => el.shape === "rect";

export const ATTRS = {
  text: [
    { key: "text", label: "Content", kind: "text", control: "template", section: "Text", default: "" },
    { key: "fontFamily", label: "Font", kind: "font", control: "font", section: "Text", default: "Montserrat" },
    { key: "fontWeight", label: "Weight", kind: "number", control: "segmented", section: "Text", default: 400, options: [{ value: 400, label: "Regular" }, { value: 700, label: "Bold" }] },
    n("fontSize", "Size", { control: "number", section: "Text", unit: "px", default: 100, min: 1 }),
    { key: "fill", label: "Colour", kind: "colour", control: "colour", section: "Text", default: "#1f1d1a" },
    { key: "align", label: "Align", kind: "text", control: "segmented", section: "Text", default: "center", options: [{ value: "left", icon: "alignLeft", label: "Left" }, { value: "center", icon: "alignCenter", label: "Centre" }, { value: "right", icon: "alignRight", label: "Right" }] },
    n("arc", "Curve", { section: "Style", min: -300, max: 300, step: 5, unit: "°" }),
    n("letterSpacing", "Spacing", { section: "Style", min: -10, max: 40, step: 0.5 }),
    n("lineHeight", "Line height", { section: "Style", min: 0.7, max: 2.2, step: 0.05, default: 1.15 }),
    n("outline", "Outline", { section: "Style", min: 0, max: 100, factor: 100, unit: "%" }),
    { key: "outlineColour", label: "Outline colour", kind: "colour", control: "colour", section: "Style", default: "#ffffff", when: (el) => (el.outline ?? 0) > 0 },
    ...LAYOUT([n("width", "Wrap width", { control: "number", section: "Layout", unit: "px", default: 900 })]),
    ...EFFECTS,
  ],
  image: [
    { key: "src", label: "Picture", kind: "image", control: "image", section: "Picture", default: null },
    { key: "fit", label: "Fit", kind: "text", control: "segmented", section: "Framing", default: "cover", options: [{ value: "cover", label: "Fill" }, { value: "contain", label: "Whole" }] },
    n("focusX", "Focus ↔", { section: "Framing", min: 0, max: 100, factor: 100, unit: "%", default: 0.5, when: (el) => (el.fit ?? "cover") === "cover" }),
    n("focusY", "Focus ↕", { section: "Framing", min: 0, max: 100, factor: 100, unit: "%", default: 0.5, when: (el) => (el.fit ?? "cover") === "cover" }),
    n("cornerRadius", "Corners", { section: "Framing", min: 0, max: 400 }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  shape: [
    { key: "shape", label: "Kind", kind: "text", control: "shape", section: "Shape", default: "rect", options: SHAPES },
    { key: "fill", label: "Fill", kind: "colour", control: "colour", section: "Shape", default: "#f4c542", when: (el) => el.shape !== "line" },
    { key: "stroke", label: "Stroke", kind: "colour", control: "colour", section: "Shape", default: "#ffffff" },
    n("strokeWidth", "Stroke width", { section: "Shape", min: 0, max: 60 }),
    n("cornerRadius", "Corners", { section: "Shape", min: 0, max: 400, when: isRect }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  art: [{ key: "src", label: "Sticker", kind: "image", control: "sticker", section: "Sticker", default: null }, ...LAYOUT(BOX), ...EFFECTS],
};

export const attrsOf = (type) => ATTRS[type] ?? [];
export const attrOf = (type, key) => attrsOf(type).find((a) => a.key === key);

export const FEATURED_FONTS = [
  "Gochi Hand", "Caveat", "Permanent Marker", "Pacifico", "Shadows Into Light", "Amatic SC", "Lobster",
  "Bebas Neue", "Anton", "Oswald", "Archivo Black", "Montserrat", "Poppins", "Playfair Display",
  "DM Serif Display", "Abril Fatface", "Righteous", "Bungee", "Fredoka", "Kalam", "Patrick Hand", "Rubik",
];

/** "Add text" styles in the Text tool, like Polotno's font combinations. */
export const TEXT_STYLES = [
  { name: "Bold heading", fontFamily: "Anton", fontSize: 150, fontWeight: 400, text: "BIG NEWS", letterSpacing: 2 },
  { name: "Handwritten", fontFamily: "Caveat", fontSize: 130, fontWeight: 700, text: "Made with love" },
  { name: "Marker", fontFamily: "Permanent Marker", fontSize: 110, fontWeight: 400, text: "Gift idea!" },
  { name: "Elegant serif", fontFamily: "Playfair Display", fontSize: 110, fontWeight: 700, text: "Limited edition" },
  { name: "Script", fontFamily: "Pacifico", fontSize: 110, fontWeight: 400, text: "Happy birthday" },
  { name: "Clean sans", fontFamily: "Montserrat", fontSize: 90, fontWeight: 700, text: "UNISEX FIT", letterSpacing: 6 },
];

export function newText(style, at) {
  return {
    id: uid("text"), type: "text", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    text: style.text ?? "Text", fontFamily: style.fontFamily ?? "Montserrat", fontWeight: style.fontWeight ?? 400,
    fontSize: style.fontSize ?? 100, fill: style.fill ?? "#1f1d1a", align: "center", width: style.width ?? 900,
    lineHeight: 1.15, letterSpacing: style.letterSpacing ?? 0, arc: 0, shadow: 0, outline: 0, outlineColour: "#ffffff",
  };
}

export function newImage(src, at, natural) {
  const longest = 700;
  const ratio = natural ? natural.width / natural.height : 1;
  const width = ratio >= 1 ? longest : longest * ratio;
  const height = ratio >= 1 ? longest / ratio : longest;
  return {
    id: uid("image"), type: "image", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    src, width, height, fit: "cover", focusX: 0.5, focusY: 0.5, cornerRadius: 0, shadow: 0,
  };
}

export function newArt(src, at) {
  return {
    id: uid("art"), type: "art", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    src, width: 360, height: 360, shadow: 0,
  };
}

export function newShape(shape, at, box = null) {
  const line = shape === "line";
  return {
    id: uid("shape"), type: "shape", shape, x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1,
    visible: true, width: box?.width ?? (line ? 520 : 500), height: box?.height ?? (line ? 24 : shape === "rect" ? 320 : 500),
    fill: "#f4c542", stroke: line ? "#1f1d1a" : "#ffffff", strokeWidth: line ? 14 : 0, cornerRadius: shape === "rect" ? 24 : 0, shadow: 0,
  };
}

export function newInstance(preset, at, scale = 1) {
  return { id: uid("inst"), type: "instance", preset: preset.id, x: at.x, y: at.y, rotation: 0, scale, values: {} };
}
