import type { Component, Copy, Element, ElementType, Kind, Value } from "./types";
export interface Attribute {
  key: string;
  label: string;
  kind: Kind;
  control: string;
  default: Value;
  section?: string;
  factor?: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string | number; label: string; icon?: string }[];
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

const n = (key: string, label: string, extra: Partial<Attribute> = {}): Attribute => ({
  key,
  label,
  kind: "number",
  control: "slider",
  default: 0,
  ...extra,
});
const LAYOUT = (size: Attribute[]): Attribute[] => [
  n("x", "X", { control: "number", section: "Layout", unit: "px" }),
  n("y", "Y", { control: "number", section: "Layout", unit: "px" }),
  ...size,
  n("rotation", "Rotation", { section: "Layout", min: -180, max: 180, unit: "°" }),
  n("scaleX", "Scale ↔", {
    control: "number",
    section: "Layout",
    factor: 100,
    unit: "%",
    default: 1,
  }),
  n("scaleY", "Scale ↕", {
    control: "number",
    section: "Layout",
    factor: 100,
    unit: "%",
    default: 1,
  }),
];
const BOX: Attribute[] = [
  n("width", "Width", { control: "number", section: "Layout", unit: "px", default: 100 }),
  n("height", "Height", { control: "number", section: "Layout", unit: "px", default: 100 }),
];
const EFFECTS: Attribute[] = [
  n("opacity", "Opacity", {
    section: "Effects",
    min: 0,
    max: 100,
    factor: 100,
    unit: "%",
    default: 1,
  }),
  n("shadow", "Shadow", { section: "Effects", min: 0, max: 100, factor: 100, unit: "%" }),
  {
    key: "visible",
    label: "Visible",
    kind: "visible",
    control: "toggle",
    section: "Effects",
    default: true,
  },
];
const isRect = (el: Element) => el.shape === "rect";

export const ATTRS: Record<ElementType, Attribute[]> = {
  text: [
    {
      key: "text",
      label: "Content",
      kind: "text",
      control: "template",
      section: "Text",
      default: "",
    },
    {
      key: "fontFamily",
      label: "Font",
      kind: "font",
      control: "font",
      section: "Text",
      default: "Montserrat",
    },
    {
      key: "fontWeight",
      label: "Weight",
      kind: "number",
      control: "segmented",
      section: "Text",
      default: 400,
      options: [
        { value: 400, label: "Regular" },
        { value: 700, label: "Bold" },
      ],
    },
    n("fontSize", "Size", { control: "number", section: "Text", unit: "px", default: 100, min: 1 }),
    {
      key: "fill",
      label: "Colour",
      kind: "colour",
      control: "colour",
      section: "Text",
      default: "#1f1d1a",
    },
    {
      key: "align",
      label: "Align",
      kind: "text",
      control: "segmented",
      section: "Text",
      default: "center",
      options: [
        { value: "left", icon: "alignLeft", label: "Left" },
        { value: "center", icon: "alignCenter", label: "Centre" },
        { value: "right", icon: "alignRight", label: "Right" },
      ],
    },
    n("arc", "Curve", { section: "Style", min: -300, max: 300, step: 5, unit: "°" }),
    n("letterSpacing", "Spacing", { section: "Style", min: -10, max: 40, step: 0.5 }),
    n("lineHeight", "Line height", {
      section: "Style",
      min: 0.7,
      max: 2.2,
      step: 0.05,
      default: 1.15,
    }),
    n("outline", "Outline", { section: "Style", min: 0, max: 100, factor: 100, unit: "%" }),
    {
      key: "outlineColour",
      label: "Outline colour",
      kind: "colour",
      control: "colour",
      section: "Style",
      default: "#ffffff",
      when: (el) => Number(el.outline ?? 0) > 0,
    },
    ...LAYOUT([
      n("width", "Wrap width", { control: "number", section: "Layout", unit: "px", default: 900 }),
    ]),
    ...EFFECTS,
  ],
  image: [
    {
      key: "src",
      label: "Picture",
      kind: "image",
      control: "image",
      section: "Picture",
      default: null,
    },
    {
      key: "fit",
      label: "Fit",
      kind: "text",
      control: "segmented",
      section: "Framing",
      default: "cover",
      options: [
        { value: "cover", label: "Fill" },
        { value: "contain", label: "Whole" },
      ],
    },
    n("focusX", "Focus ↔", {
      section: "Framing",
      min: 0,
      max: 100,
      factor: 100,
      unit: "%",
      default: 0.5,
      when: (el) => (el.fit ?? "cover") === "cover",
    }),
    n("focusY", "Focus ↕", {
      section: "Framing",
      min: 0,
      max: 100,
      factor: 100,
      unit: "%",
      default: 0.5,
      when: (el) => (el.fit ?? "cover") === "cover",
    }),
    n("cornerRadius", "Corners", { section: "Framing", min: 0, max: 400 }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  shape: [
    {
      key: "shape",
      label: "Kind",
      kind: "text",
      control: "shape",
      section: "Shape",
      default: "rect",
      options: SHAPES,
    },
    {
      key: "fill",
      label: "Fill",
      kind: "colour",
      control: "colour",
      section: "Shape",
      default: "#f4c542",
      when: (el) => el.shape !== "line",
    },
    {
      key: "stroke",
      label: "Stroke",
      kind: "colour",
      control: "colour",
      section: "Shape",
      default: "#ffffff",
    },
    n("strokeWidth", "Stroke width", { section: "Shape", min: 0, max: 60 }),
    n("cornerRadius", "Corners", { section: "Shape", min: 0, max: 400, when: isRect }),
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
  art: [
    {
      key: "src",
      label: "Sticker",
      kind: "image",
      control: "sticker",
      section: "Sticker",
      default: null,
    },
    ...LAYOUT(BOX),
    ...EFFECTS,
  ],
};

export const attrsOf = (type: ElementType) => ATTRS[type];
export const attrOf = (type: ElementType, key: string) => attrsOf(type).find((a) => a.key === key);
export const numberOf = (el: Element, key: string, fallback = 0) =>
  typeof el[key] === "number" ? el[key] : fallback;
type Point = { x: number; y: number };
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
