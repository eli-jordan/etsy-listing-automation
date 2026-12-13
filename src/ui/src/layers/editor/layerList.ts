import { SHAPES } from "../core/model";
import { describeRef, parse, singleRef } from "../core/refs";
import type { Component, Context, Layer, Value, Variable } from "../core/types";

/** A reference as people read it: its label ("Pet name" for `{listing.sample.answer.name}`), or
 * its last segment when nothing knows it (interactions.md, *The side panel*: never raw braces). */
export function refLabel(path: string, ctx: Context, vars: Variable[] = []): string {
  return describeRef(path, ctx, vars)?.label ?? path.split(".").at(-1) ?? path;
}

/** A value with every reference shown by its label. */
export function readable(value: Value, ctx: Context, vars: Variable[] = []): string {
  return parse(value)
    .map((part) => (part.ref ? refLabel(part.ref, ctx, vars) : part.lit))
    .join("");
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A picture value's short name: a sticker's words, a file's name without its folder or type. */
export function pictureName(src: Value, ctx: Context, vars: Variable[] = []): string {
  if (typeof src !== "string" || src === "") return "";
  const path = singleRef(src);
  if (path) return refLabel(path, ctx, vars);
  const sticker = /^sticker:[a-z0-9_]+\/([a-z0-9_]+)$/.exec(src);
  if (sticker?.[1]) return capital(sticker[1].replaceAll("_", " "));
  const file = src.split(/[?#]/)[0]?.split("/").at(-1) ?? src;
  return decodeURIComponent(file).replace(/\.[a-z0-9]+$/i, "");
}

/** A layer's name in the layers list (the prototype's `layerName`, P5). `vars` are the
 * component's variables while one is being edited. */
export function layerName(
  layer: Layer,
  components: readonly Component[],
  ctx: Context,
  vars: Variable[] = [],
): string {
  if (layer.type === "component")
    return components.find((c) => c.id === layer.component)?.name ?? "Missing component";
  if (layer.type === "text") return readable(layer.text, ctx, vars).trim() || "Empty text";
  if (layer.type === "shape")
    return SHAPES.find((shape) => shape.value === layer.shape)?.label ?? "Shape";
  return pictureName(layer.src, ctx, vars) || (layer.type === "art" ? "Sticker" : "Image");
}

export type LayerRow = { layer: Layer } | { group: string; members: Layer[] };

/** The list's rows, top first. A group shows once, where its top member is, with its members
 * (top first) under it. */
export function layerRows(layers: readonly Layer[]): LayerRow[] {
  const top = [...layers].reverse();
  const seen = new Set<string>();
  return top.flatMap<LayerRow>((layer) => {
    if (layer.groupId === undefined) return [{ layer }];
    if (seen.has(layer.groupId)) return [];
    seen.add(layer.groupId);
    return [{ group: layer.groupId, members: top.filter((m) => m.groupId === layer.groupId) }];
  });
}
