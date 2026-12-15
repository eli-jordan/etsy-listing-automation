import { SHAPES } from "../core/model";
import { describeRef, parse, singleRef } from "../core/refs";
import type { Component, Context, Layer, Value, Variable } from "../core/types";

export function refLabel(path: string, ctx: Context, vars: Variable[] = []): string {
  return (
    describeRef(path, ctx, vars)?.label ?? (path.split(".").at(-1) ?? path).replaceAll("_", " ")
  );
}

export function readable(value: Value, ctx: Context, vars: Variable[] = []): string {
  return parse(value)
    .map((part) => (part.ref ? refLabel(part.ref, ctx, vars) : part.lit))
    .join("");
}

/** "Paw Prints" for `sticker:fluent/paw_prints`, "" for any other picture. */
export function stickerName(src: string): string {
  const id = /^sticker:[a-z0-9_]+\/([a-z0-9_]+)$/.exec(src)?.[1] ?? "";
  return id.replaceAll("_", " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export function pictureName(src: Value, ctx: Context, vars: Variable[] = []): string {
  if (typeof src !== "string" || src === "") return "";
  const path = singleRef(src);
  if (path) return refLabel(path, ctx, vars);
  const sticker = stickerName(src);
  if (sticker) return sticker;
  const file = src.split(/[?#]/)[0]?.split("/").at(-1) ?? src;
  return decodeURIComponent(file).replace(/\.[a-z0-9]+$/i, "");
}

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
    return SHAPES.find((shape) => shape.value === (layer.shape ?? "rect"))?.label ?? "Shape";
  return pictureName(layer.src, ctx, vars) || (layer.type === "art" ? "Sticker" : "Image");
}

export type LayerRow = { layer: Layer } | { group: string; members: Layer[] };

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
