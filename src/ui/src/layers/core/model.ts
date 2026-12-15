import type { Component, Copy, Element, ElementType, Kind, Value } from "./types";
export interface Attribute {
  key: string;
  label: string;
  kind: Kind;
  default: Value;
  section: string;
  factor?: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** A number with a `max` gets a slider; a value with `options`, a choice between them. */
  options?: { value: string | number; label: string }[];
  when?: (el: Element) => boolean;
}
export const SIZE = 2048;

export const uid = (prefix = "el") => `${prefix}_${crypto.randomUUID()}`;

export const KINDS = {
  text: { label: "Text" },
  number: { label: "Number" },
  colour: { label: "Colour" },
  image: { label: "Image" },
  font: { label: "Font" },
  visible: { label: "Show / hide" },
};

export const KIND_DEFAULTS: Record<Kind, Value> = {
  text: "",
  number: 0,
  colour: "#1f1d1a",
  image: null,
  font: "Montserrat",
  visible: true,
};

export const SHAPES = [
  { value: "rect", label: "Rectangle" },
  { value: "ellipse", label: "Ellipse" },
  { value: "line", label: "Line" },
  { value: "triangle", label: "Triangle" },
  { value: "star", label: "Star" },
];

const attr = (
  section: string,
  kind: Kind,
  key: string,
  label: string,
  fallback: Value,
  extra: Partial<Attribute> = {},
): Attribute => ({ key, label, kind, section, default: fallback, ...extra });
const PERCENT = { min: 0, max: 100, factor: 100, unit: "%" };
const LAYOUT = (size: Attribute[]): Attribute[] => [
  attr("Layout", "number", "x", "X", 0, { unit: "px" }),
  attr("Layout", "number", "y", "Y", 0, { unit: "px" }),
  ...size,
  attr("Layout", "number", "rotation", "Rotation", 0, { min: -180, max: 180, unit: "°" }),
  attr("Layout", "number", "scaleX", "Scale ↔", 1, { factor: 100, unit: "%" }),
  attr("Layout", "number", "scaleY", "Scale ↕", 1, { factor: 100, unit: "%" }),
];
const BOX: Attribute[] = [
  attr("Layout", "number", "width", "Width", 100, { unit: "px" }),
  attr("Layout", "number", "height", "Height", 100, { unit: "px" }),
];
const EFFECTS: Attribute[] = [
  attr("Effects", "number", "opacity", "Opacity", 1, PERCENT),
  attr("Effects", "number", "shadow", "Shadow", 0, PERCENT),
  attr("Effects", "visible", "visible", "Visible", true),
];
const COVERS = { ...PERCENT, when: (el: Element) => (el.fit ?? "cover") === "cover" };

export const ATTRS: Record<ElementType, Attribute[]> = {
  text: [
    attr("Text", "text", "text", "Content", ""),
    attr("Text", "font", "fontFamily", "Font", "Montserrat"),
    attr("Text", "number", "fontWeight", "Weight", 400, {
      options: [
        { value: 400, label: "Regular" },
        { value: 700, label: "Bold" },
      ],
    }),
    attr("Text", "number", "fontSize", "Size", 100, { unit: "px", min: 1 }),
    attr("Text", "colour", "fill", "Colour", "#1f1d1a"),
    attr("Text", "text", "align", "Align", "center", {
      options: [
        { value: "left", label: "Left" },
        { value: "center", label: "Centre" },
        { value: "right", label: "Right" },
      ],
    }),
    attr("Style", "number", "arc", "Curve", 0, { min: -300, max: 300, step: 5, unit: "°" }),
    attr("Style", "number", "letterSpacing", "Spacing", 0, { min: -10, max: 40, step: 0.5 }),
    attr("Style", "number", "lineHeight", "Line height", 1.15, { min: 0.7, max: 2.2, step: 0.05 }),
    attr("Style", "number", "outline", "Outline", 0, PERCENT),
    attr("Style", "colour", "outlineColour", "Outline colour", "#ffffff", {
      when: (el) => Number(el.outline ?? 0) > 0,
    }),
    ...LAYOUT([attr("Layout", "number", "width", "Wrap width", 900, { unit: "px" })]),
    ...EFFECTS,
  ],
  image: [
    attr("Picture", "image", "src", "Picture", null),
    attr("Framing", "text", "fit", "Fit", "cover", {
      options: [
        { value: "cover", label: "Fill" },
        { value: "contain", label: "Whole" },
      ],
    }),
    attr("Framing", "number", "focusX", "Focus ↔", 0.5, COVERS),
    attr("Framing", "number", "focusY", "Focus ↕", 0.5, COVERS),
    attr("Framing", "number", "cornerRadius", "Corners", 0, { min: 0, max: 400 }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  shape: [
    attr("Shape", "text", "shape", "Kind", "rect", { options: SHAPES }),
    attr("Shape", "colour", "fill", "Fill", "#f4c542", { when: (el) => el.shape !== "line" }),
    attr("Shape", "colour", "stroke", "Stroke", "#ffffff"),
    attr("Shape", "number", "strokeWidth", "Stroke width", 0, { min: 0, max: 60 }),
    attr("Shape", "number", "cornerRadius", "Corners", 0, {
      min: 0,
      max: 400,
      when: (el) => el.shape === "rect",
    }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  art: [attr("Sticker", "image", "src", "Sticker", null), ...LAYOUT(BOX), ...EFFECTS],
};

export const attrsOf = (type: ElementType) => ATTRS[type];
/** Kinds typed or searched for, so edits to one in a row are one undo step. */
export const TYPED: Kind[] = ["text", "number", "image", "font"];
export const numberOf = (el: Element, key: string, fallback = 0) =>
  typeof el[key] === "number" ? el[key] : fallback;
type Point = { x: number; y: number };
/** The point this share of the way across and down a box. */
export const within = (box: Point & { width: number; height: number }, share = 0.5): Point => ({
  x: Math.round((box.x + box.width * share) * 100) / 100,
  y: Math.round((box.y + box.height * share) * 100) / 100,
});
function element(type: ElementType, at: Point, values: Record<string, Value>): Element {
  return {
    ...Object.fromEntries(attrsOf(type).map((a) => [a.key, a.default])),
    id: uid(type),
    type,
    ...at,
    ...values,
  };
}
export const newText = (style: Record<string, Value>, at: Point) =>
  element("text", at, { text: "Text", ...style });
export function newImage(
  src: string,
  at: Point,
  natural?: { width: number; height: number },
): Element {
  const ratio = natural ? natural.width / natural.height : 1;
  return element("image", at, {
    src,
    width: ratio >= 1 ? 700 : 700 * ratio,
    height: ratio >= 1 ? 700 / ratio : 700,
  });
}
export const newArt = (src: string, at: Point) =>
  element("art", at, { src, width: 360, height: 360 });
export function newShape(
  shape: string,
  at: Point,
  box?: { width: number; height: number },
): Element {
  const line = shape === "line";
  const height = shape === "rect" ? 320 : 500;
  return element("shape", at, {
    shape,
    width: box?.width ?? (line ? 520 : 500),
    height: box?.height ?? (line ? 24 : height),
    stroke: line ? "#1f1d1a" : "#ffffff",
    strokeWidth: line ? 14 : 0,
    cornerRadius: shape === "rect" ? 24 : 0,
  });
}
/** How much smaller a new part starts on a component's canvas than on a mockup image. */
export const partScale = (size: { width: number; height: number }) =>
  Math.min(1, Math.min(size.width, size.height) / 900);
/** An element with its lengths multiplied: a new one, whose lengths are literals. */
export function scaled(el: Element, scale: number): Element {
  const lengths = ["width", "height", "fontSize", "letterSpacing"].filter(
    (key) => typeof el[key] === "number",
  );
  return {
    ...el,
    ...Object.fromEntries(lengths.map((key) => [key, Math.round(numberOf(el, key) * scale)])),
  };
}
export const newComponent = (component: Pick<Component, "id">, at: Point, scale = 1): Copy => ({
  id: uid("inst"),
  type: "component",
  component: component.id,
  ...at,
  scale,
  values: {},
});
