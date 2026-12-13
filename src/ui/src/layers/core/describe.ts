import { numberOf } from "./model";
import type { Element, ElementType, Resolved } from "./types";
export interface Spec {
  className: "Text" | "TextPath" | "Image" | "Rect" | "Ellipse" | "Line" | "Group";
  attrs: Record<string, unknown>;
  children?: Spec[];
}
export interface Scene {
  background?: string;
  size: { width: number; height: number };
  nodes: Resolved[];
}
export interface DescribeOptions {
  placeholders?: boolean;
}
import { fontWeightOf } from "./resolve";

export const SVG_SIZE = 1024;

function placement(el: Element) {
  return {
    id: el.id,
    name: el.id.includes("/") ? el.id.split("/").pop() : el.id,
    x: numberOf(el, "x"),
    y: numberOf(el, "y"),
    rotation: numberOf(el, "rotation", 0),
    scaleX: numberOf(el, "scaleX", 1),
    scaleY: numberOf(el, "scaleY", 1),
    opacity: numberOf(el, "opacity", 1),
    visible: el.visible !== false,
  };
}

function shadow(strength: number, size = 1) {
  if (!strength) return { shadowEnabled: false };
  return {
    shadowEnabled: true,
    shadowColor: "#000000",
    shadowOpacity: Math.min(1, 0.6 * strength),
    shadowBlur: 26 * size,
    shadowOffset: { x: 5 * size, y: 11 * size },
  };
}

export function arcPath(length: number, degrees: number) {
  const theta = (Math.min(Math.abs(degrees), 340) * Math.PI) / 180;
  const r = length / theta;
  const sag = r * (1 - Math.cos(theta / 2));
  const up = degrees > 0 ? 1 : -1;
  const pt = (phi: number) => [r * Math.sin(phi), up * (r * (1 - Math.cos(phi)) - sag / 2)];
  const span = Math.min(theta * 3, Math.PI * 1.9);
  const [x1 = 0, y1 = 0] = pt(-span / 2);
  const [x2 = 0, y2 = 0] = pt(span / 2);
  const f = (v: number) => Math.round(v * 100) / 100;
  return `M ${f(x1)} ${f(y1)} A ${f(r)} ${f(r)} 0 ${span > Math.PI ? 1 : 0} ${up > 0 ? 1 : 0} ${f(x2)} ${f(y2)}`;
}

function describeText(el: Element): Spec {
  const common = {
    ...placement(el),
    text: el.text,
    fontFamily: el.fontFamily,
    fontStyle: fontWeightOf(el) === 700 ? "bold" : "normal",
    fontSize: numberOf(el, "fontSize"),
    fill: el.fill,
    letterSpacing: numberOf(el, "letterSpacing", 0),
    ...shadow(numberOf(el, "shadow"), numberOf(el, "fontSize") / 120),
    ...(numberOf(el, "outline")
      ? {
          stroke: el.outlineColour ?? "#ffffff",
          strokeWidth: numberOf(el, "outline") * numberOf(el, "fontSize") * 0.14,
          fillAfterStrokeEnabled: true,
          lineJoin: "round",
        }
      : {}),
  };
  if (Math.abs(numberOf(el, "arc", 0)) >= 1) {
    return {
      className: "TextPath",
      attrs: {
        ...common,
        data: arcPath(numberOf(el, "width"), numberOf(el, "arc")),
        align: "center",
        textBaseline: "middle",
      },
    };
  }
  return {
    className: "Text",
    attrs: {
      ...common,
      anchor: "center",
      width: numberOf(el, "width"),
      align: el.align ?? "center",
      lineHeight: numberOf(el, "lineHeight", 1.15),
      wrap: "word",
    },
  };
}

function placeholder(el: Element): Spec {
  return {
    className: "Rect",
    attrs: {
      ...placement(el),
      width: numberOf(el, "width"),
      height: numberOf(el, "height"),
      offsetX: numberOf(el, "width") / 2,
      offsetY: numberOf(el, "height") / 2,
      fill: "#e7e4de",
      stroke: "#b9b3a8",
      strokeWidth: Math.max(2, numberOf(el, "width") / 120),
      dash: [numberOf(el, "width") / 30, numberOf(el, "width") / 40],
      cornerRadius: numberOf(el, "cornerRadius", 0),
    },
  };
}

const TYPES: Record<ElementType, (el: Element, opts: DescribeOptions) => Spec | null> = {
  text: describeText,

  image: (el, opts) => {
    if (!el.src) return opts.placeholders ? placeholder(el) : null;
    return {
      className: "Image",
      attrs: {
        ...placement(el),
        src: el.src,
        width: numberOf(el, "width"),
        height: numberOf(el, "height"),
        offsetX: numberOf(el, "width") / 2,
        offsetY: numberOf(el, "height") / 2,
        fit: el.fit ?? "cover",
        focusX: numberOf(el, "focusX", 0.5),
        focusY: numberOf(el, "focusY", 0.5),
        cornerRadius: numberOf(el, "cornerRadius", 0),
        ...shadow(
          numberOf(el, "shadow"),
          Math.max(numberOf(el, "width"), numberOf(el, "height")) / 600,
        ),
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
        width: numberOf(el, "width"),
        height: numberOf(el, "height"),
        offsetX: numberOf(el, "width") / 2,
        offsetY: numberOf(el, "height") / 2,
        fit: "contain",
        ...shadow(numberOf(el, "shadow"), numberOf(el, "width") / 600),
      },
    };
  },

  shape: (el) => {
    const paint = {
      fill: el.fill,
      ...(numberOf(el, "strokeWidth")
        ? { stroke: el.stroke, strokeWidth: numberOf(el, "strokeWidth") }
        : {}),
      ...shadow(
        numberOf(el, "shadow"),
        Math.max(numberOf(el, "width"), numberOf(el, "height")) / 600,
      ),
    };
    if (el.shape === "ellipse") {
      return {
        className: "Ellipse",
        attrs: {
          ...placement(el),
          radiusX: numberOf(el, "width") / 2,
          radiusY: numberOf(el, "height") / 2,
          ...paint,
        },
      };
    }
    const w = numberOf(el, "width") / 2;
    const h = numberOf(el, "height") / 2;
    if (el.shape === "line") {
      return {
        className: "Line",
        attrs: {
          ...placement(el),
          points: [-w, 0, w, 0],
          stroke: el.stroke,
          strokeWidth: Math.max(1, numberOf(el, "strokeWidth") || 1),
          lineCap: "round",
          hitStrokeWidth: Math.max(24, numberOf(el, "strokeWidth") || 1),
          ...shadow(numberOf(el, "shadow"), numberOf(el, "width") / 600),
        },
      };
    }
    if (el.shape === "triangle")
      return {
        className: "Line",
        attrs: {
          ...placement(el),
          points: [0, -h, w, h, -w, h],
          closed: true,
          lineJoin: "round",
          ...paint,
        },
      };
    if (el.shape === "star") {
      const points = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const k = i % 2 ? 0.45 : 1;
        points.push(
          Math.round(Math.cos(a) * w * k * 100) / 100,
          Math.round(Math.sin(a) * h * k * 100) / 100,
        );
      }
      return {
        className: "Line",
        attrs: { ...placement(el), points, closed: true, lineJoin: "round", ...paint },
      };
    }
    return {
      className: "Rect",
      attrs: {
        ...placement(el),
        width: numberOf(el, "width"),
        height: numberOf(el, "height"),
        offsetX: numberOf(el, "width") / 2,
        offsetY: numberOf(el, "height") / 2,
        cornerRadius: numberOf(el, "cornerRadius", 0),
        ...paint,
      },
    };
  },
};
export function describeElement(el: Resolved, opts: DescribeOptions = {}): Spec | null {
  if (el.type !== "group") return TYPES[el.type](el, opts);
  return {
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
    },
    children: el.children.flatMap((c) => {
      const spec = describeElement(c, opts);
      return spec ? [spec] : [];
    }),
  };
}
export function describeScene(scene: Scene, opts: DescribeOptions = {}): Spec[] {
  const base: Spec[] = scene.background
    ? [
        {
          className: "Image",
          attrs: {
            id: "background",
            name: "background",
            src: scene.background,
            width: scene.size.width,
            height: scene.size.height,
            locked: true,
          },
        },
      ]
    : [];
  return [
    ...base,
    ...scene.nodes.flatMap((n) => {
      const spec = describeElement(n, opts);
      return spec ? [spec] : [];
    }),
  ];
}
export function sourcesOf(specs: Spec[]): string[] {
  return specs.flatMap((n) => [
    ...(typeof n.attrs.src === "string" ? [n.attrs.src] : []),
    ...sourcesOf(n.children ?? []),
  ]);
}

const OWN = new Set(["src", "fit", "focusX", "focusY", "anchor", "locked"]);

export function konvaAttrs(attrs: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(attrs).filter(([k]) => !OWN.has(k)));
}

// P5: both backends rasterise SVGs at 1024 so their output differs only at antialiased edges.
export function sizedSvg(svg: string): string {
  return svg.replace(
    /<svg\b([^>]*)>/,
    (_match, attrs: string) =>
      `<svg${attrs.replace(/\s(width|height)=["'][^"']*["']/g, "")} width="${SVG_SIZE}" height="${SVG_SIZE}">`,
  );
}
