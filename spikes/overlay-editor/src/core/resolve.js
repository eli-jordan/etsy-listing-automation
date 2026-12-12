// SPIKE, throwaway. Variables and presets to concrete elements: the one expansion step. The editor,
// the browser renderer and the Node renderer all call `resolveNodes`, so a filled preset can't come
// out differently in two places.
import { readSource } from "./model.js";

const TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

export const tokensIn = (text) => [...String(text ?? "").matchAll(TOKEN)].map((m) => m[1]);

export function fillTokens(text, values) {
  return String(text ?? "").replace(TOKEN, (_, name) => {
    const v = values[name];
    return v === undefined || v === null ? "" : String(v);
  });
}

/** Each variable's value and where it came from: "override" (typed for this image), "listing" or "default". */
export function variableState(preset, overrides, ctx) {
  const out = {};
  for (const v of preset.variables) {
    const fromListing = readSource(v.source, ctx);
    if (overrides && Object.hasOwn(overrides, v.name)) out[v.name] = { value: overrides[v.name], from: "override", listing: fromListing };
    else if (fromListing !== undefined && fromListing !== null && fromListing !== "") out[v.name] = { value: fromListing, from: "listing", listing: fromListing };
    else out[v.name] = { value: v.default ?? (v.kind === "visible" ? true : null), from: "default", listing: fromListing };
  }
  return out;
}

export function variableValues(preset, overrides, ctx) {
  return Object.fromEntries(Object.entries(variableState(preset, overrides, ctx)).map(([k, s]) => [k, s.value]));
}

function coerce(prop, value) {
  if (prop === "visible") return value !== false && value !== "false";
  if (prop === "fontSize") return Number(value) || 1;
  return value;
}

/** One element with its bindings and tokens filled in. */
export function fillElement(el, values) {
  const out = { ...el };
  for (const [prop, name] of Object.entries(el.bind ?? {})) {
    if (values[name] !== undefined && values[name] !== null) out[prop] = coerce(prop, values[name]);
    else if (prop === "src") out.src = null;
  }
  if (out.type === "text") out.text = fillTokens(out.text, values);
  delete out.bind;
  return out;
}

/**
 * Top-level nodes to concrete ones. An instance becomes
 * { type: "group", id, x, y, rotation, scale, width, height, children } with its children filled.
 * `previewValues` (optional) fills bound elements outside instances, for the preset editor.
 */
export function resolveNodes(nodes, presets, ctx, previewValues = null) {
  const byId = new Map(presets.map((p) => [p.id, p]));
  return nodes.flatMap((node) => {
    if (node.type !== "instance") return [previewValues ? fillElement(node, previewValues) : node];
    const preset = byId.get(node.preset);
    if (!preset) return [];
    const values = variableValues(preset, node.values, ctx);
    return [
      {
        type: "group",
        id: node.id,
        preset: preset.id,
        x: node.x,
        y: node.y,
        rotation: node.rotation ?? 0,
        scale: node.scale ?? 1,
        width: preset.width,
        height: preset.height,
        children: preset.elements.map((child) => ({ ...fillElement(child, values), id: `${node.id}/${child.id}` })),
      },
    ];
  });
}

/** Unlink an instance: its children as plain top-level elements, placed where they were drawn. */
export function detachInstance(node, preset, ctx, newId) {
  const values = variableValues(preset, node.values, ctx);
  const s = node.scale ?? 1;
  const r = ((node.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return preset.elements.map((child) => {
    const filled = fillElement(child, values);
    const lx = (child.x - preset.width / 2) * s;
    const ly = (child.y - preset.height / 2) * s;
    return {
      ...filled,
      id: newId(child.type),
      x: node.x + lx * cos - ly * sin,
      y: node.y + lx * sin + ly * cos,
      rotation: (child.rotation ?? 0) + (node.rotation ?? 0),
      scaleX: (child.scaleX ?? 1) * s,
      scaleY: (child.scaleY ?? 1) * s,
    };
  });
}

/** For in-place editing of a text in a linked instance: if the text is "fixed{{v}}fixed" and the
 *  edited string keeps the fixed parts, return { name, value }; otherwise null. */
export function tokenEdit(template, edited) {
  const names = tokensIn(template);
  if (names.length !== 1) return null;
  const [before, after] = template.split(/\{\{\s*[A-Za-z0-9_]+\s*\}\}/);
  if (!edited.startsWith(before) || !edited.endsWith(after) || edited.length < before.length + after.length) return null;
  return { name: names[0], value: edited.slice(before.length, edited.length - after.length) };
}

/** Every image source and font a resolved scene needs. */
export function needs(resolved) {
  const srcs = new Set();
  const fonts = new Map();
  const walk = (n) => {
    if (n.visible === false) return;
    if ((n.type === "image" || n.type === "art") && n.src) srcs.add(n.src);
    if (n.type === "text") fonts.set(`${n.fontFamily}|${fontWeightOf(n)}`, { family: n.fontFamily, weight: fontWeightOf(n) });
    (n.children ?? []).forEach(walk);
  };
  resolved.forEach(walk);
  return { srcs: [...srcs], fonts: [...fonts.values()] };
}

export const fontWeightOf = (n) => (Number(n.fontWeight) >= 600 ? 700 : 400);
