import { newArt, newComponent, newImage, newShape, newText, numberOf } from "../core/model";
import { isRef } from "../core/refs";
import type { Component, Copy, Element, Layer, Resolved, Value } from "../core/types";

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Box = Point & Size;
export type Changes = Record<string, Partial<Layer>>;

/** A handle can't change an attribute that follows a reference. */
function follows(layer: Layer, ...keys: string[]): boolean {
  const own = layer as unknown as Record<string, unknown>;
  return keys.some((key) => isRef(own[key]));
}

const isCurved = (text: Element) => Math.abs(numberOf(text, "arc", 0)) >= 1;

export const canDrag = (layer: Layer) => !follows(layer, "x", "y");

const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"];
const SIDES = ["middle-left", "middle-right"];

function anchorsFor(layers: Layer[]): string[] {
  if (layers.some((layer) => layer.locked)) return [];
  if (layers.some((layer) => follows(layer, "x", "y", "width", "height", "fontSize"))) return [];
  const only = layers.length === 1 ? layers[0] : undefined;
  if (only?.type === "component" || only?.type === "art") return CORNERS;
  if (only?.type === "text")
    return isCurved(only) || follows(only, "arc") ? CORNERS : [...CORNERS, ...SIDES];
  return [...CORNERS, "top-center", ...SIDES, "bottom-center"];
}

/** The handles a selection gets, resize anchors by Konva's names. */
export function handlesFor(layers: Layer[]): { anchors: string[]; rotate: boolean } {
  // Several layers turn around one centre, so they move too.
  const turned = layers.length > 1 ? ["rotation", "x", "y"] : ["rotation"];
  return {
    anchors: anchorsFor(layers),
    rotate: !layers.some((layer) => layer.locked || follows(layer, ...turned)),
  };
}

/** A layer as a gesture left it drawn. */
export interface Drawn extends Point {
  rotation: number;
  scaleX: number;
  scaleY: number;
  /** Counts for a straight text alone: a side handle changes its wrap width, not its scale. */
  width: number;
}

const MIN_WRAP = 40;
export const wrapWidth = (width: number) => Math.max(MIN_WRAP, width);

/** Turning leaves rounding errors in a layer's scale. */
const differ = (a: number, b: number) => Math.abs(a - b) > 1e-6 * Math.abs(b);

function resized(el: Resolved, drawn: Drawn): boolean {
  if (el.type === "group") return differ(drawn.scaleX, el.scale);
  return (
    differ(drawn.scaleX, numberOf(el, "scaleX", 1)) ||
    differ(drawn.scaleY, numberOf(el, "scaleY", 1)) ||
    (el.type === "text" && !isCurved(el) && differ(drawn.width, numberOf(el, "width")))
  );
}

function sizeOf(el: Resolved, drawn: Drawn): Partial<Layer> {
  if (!resized(el, drawn)) return {};
  if (el.type === "group") return { scale: Math.round(drawn.scaleX * 1000) / 1000 };
  const wider = drawn.scaleX / numberOf(el, "scaleX", 1);
  const taller = drawn.scaleY / numberOf(el, "scaleY", 1);
  if (el.type === "text") {
    // Konva draws a curved text as a path, whose width isn't the layer's.
    const width = isCurved(el) ? numberOf(el, "width") : drawn.width;
    return {
      fontSize: Math.max(6, Math.round(numberOf(el, "fontSize") * taller * 10) / 10),
      width: wrapWidth(Math.round(width * wider)),
    };
  }
  return {
    width: Math.max(8, Math.round(numberOf(el, "width") * Math.abs(wider))),
    height: Math.max(8, Math.round(numberOf(el, "height") * Math.abs(taller))),
  };
}

/** What a finished move, resize or turn changes on `layer`, drawn until then as `el`. What
 * follows a reference is left out: it keeps its value. */
export function changesOf(layer: Layer, el: Resolved, drawn: Drawn): Partial<Layer> {
  const changes = { x: drawn.x, y: drawn.y, rotation: drawn.rotation, ...sizeOf(el, drawn) };
  return Object.fromEntries(Object.entries(changes).filter(([key]) => !follows(layer, key)));
}

/** Moves the layers; an axis that follows a reference keeps its value. */
export const moved = (layers: Layer[], dx: number, dy: number): Changes =>
  Object.fromEntries(
    layers.map((layer) => [
      layer.id,
      {
        ...(follows(layer, "x") ? {} : { x: Number(layer.x ?? 0) + dx }),
        ...(follows(layer, "y") ? {} : { y: Number(layer.y ?? 0) + dy }),
      },
    ]),
  );

/** Puts the layers' centres on one line, the locked ones' when there are any, or null when one of
 * them follows a reference there. */
export function aligned(layers: Layer[], axis: "x" | "y"): Changes | null {
  if (layers.some((layer) => follows(layer, axis))) return null;
  const [fixed, free] = [layers.filter((l) => l.locked), layers.filter((l) => !l.locked)];
  const positions = (fixed.length > 0 ? fixed : free).map((layer) => Number(layer[axis] ?? 0));
  const centre = (Math.min(...positions) + Math.max(...positions)) / 2;
  return Object.fromEntries(free.map((layer) => [layer.id, { [axis]: centre }]));
}

/** The point this share of the way across and down a box. */
const within = (box: Box, share = 0.5): Point => ({
  x: Math.round((box.x + box.width * share) * 100) / 100,
  y: Math.round((box.y + box.height * share) * 100) / 100,
});

const LENGTHS = ["width", "height", "fontSize", "letterSpacing"];
function scaled(el: Element, scale: number): Element {
  const lengths = LENGTHS.filter((key) => typeof el[key] === "number");
  return {
    ...el,
    ...Object.fromEntries(lengths.map((key) => [key, Math.round(numberOf(el, key) * scale)])),
  };
}

/** What new layers are put on: a mockup image, or the canvas of a component being defined. */
export interface Surface {
  size: Size;
  /** The part of it on screen. */
  visible: Box;
  component: boolean;
}

/** Makes new layers, placed and sized for the surface. */
export function newLayersOn({ size, visible, component }: Surface) {
  const shortest = Math.min(size.width, size.height);
  const fitted = (el: Element) => (component ? scaled(el, Math.min(1, shortest / 900)) : el);
  return {
    plainText: (at: Point = within(visible)): Element =>
      newText(
        {
          text: "Your text",
          fontWeight: 700,
          ...(component ? { fontSize: 60, width: 400 } : { fontSize: 110 }),
        },
        at,
      ),
    styledText: (style: Record<string, Value>): Element => fitted(newText(style, within(visible))),
    image: (src: string, natural: Size): Element => fitted(newImage(src, within(visible), natural)),
    sticker: (src: string, natural: Size): Element => fitted(newArt(src, within(visible), natural)),
    /** Fills the box drawn for it, or takes its usual size where the pointer was pressed. */
    shape: (shape: string, pressed: Point, drawn: Box | null): Element => {
      if (!drawn || drawn.width <= 4) return fitted(newShape(shape, pressed));
      const minHeight = shape === "line" ? 24 : 8;
      const centre = { x: drawn.x + drawn.width / 2, y: drawn.y + drawn.height / 2 };
      return newShape(shape, centre, {
        width: Math.round(drawn.width),
        height: Math.round(Math.max(minHeight, drawn.height)),
      });
    },
    copy: (of: Component): Copy => {
      const scale = Math.min(1, (shortest * 0.32) / Math.max(...of.size));
      return newComponent(of, within(visible, 0.72), Math.round(scale * 100) / 100);
    },
  };
}
