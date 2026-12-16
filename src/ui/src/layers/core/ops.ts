import { attrsOf, KIND_DEFAULTS, SIZE, uid } from "./model";
import { parse, refsIn, renameRefs, serialize, singleRef } from "./refs";
import { detachInstance } from "./resolve";
import type { Component, Context, Copy, Element, Field, Kind, Layer, Value } from "./types";

export function withGroups(ids: string[], layers: Layer[]): string[] {
  const groups = new Set(
    layers.filter((n) => ids.includes(n.id) && n.groupId).map((n) => n.groupId),
  );
  return [
    ...new Set([
      ...ids,
      ...layers.filter((n) => n.groupId && groups.has(n.groupId)).map((n) => n.id),
    ]),
  ];
}
/** The layers of `ids` that the canvas and the keyboard may move or delete. */
export const unlocked = (layers: Layer[], ids: string[]): Layer[] =>
  layers.filter((n) => ids.includes(n.id) && !n.locked);
export function group(layers: Layer[], ids: string[], newId = uid): Layer[] {
  const selected = new Set(withGroups(ids, layers));
  if (selected.size < 2) return structuredClone(layers);
  const groupId = newId("group");
  const top = layers.reduce((last, n, i) => (selected.has(n.id) ? i : last), -1);
  const below = layers.slice(0, top + 1).filter((n) => !selected.has(n.id));
  const picked = layers.filter((n) => selected.has(n.id)).map((n) => ({ ...n, groupId }));
  return structuredClone([...below, ...picked, ...layers.slice(top + 1)]);
}
export function ungroup(layers: Layer[], ids: string[]): Layer[] {
  const groups = new Set(layers.filter((n) => ids.includes(n.id)).map((n) => n.groupId));
  return structuredClone(layers).map((n) => {
    if (groups.has(n.groupId)) delete n.groupId;
    return n;
  });
}
/** How far each copy lands from the one before, right and down. */
export const PASTE_OFFSET = 48;
export function paste(layers: Layer[], newId = uid, offset = PASTE_OFFSET): Layer[] {
  const groups = new Map<string, string>();
  return structuredClone(layers).map((n) => {
    const id = newId(n.type === "component" ? "inst" : n.type);
    if (n.groupId) {
      const groupId = groups.get(n.groupId) ?? newId("group");
      groups.set(n.groupId, groupId);
      n.groupId = groupId;
    }
    delete n.locked;
    return {
      ...n,
      id,
      ...(typeof n.x === "number" ? { x: n.x + offset } : {}),
      ...(typeof n.y === "number" ? { y: n.y + offset } : {}),
    };
  });
}
export function reorder(
  layers: Layer[],
  ids: string[],
  direction: "front" | "back" | "forward" | "backward",
): Layer[] {
  const selected = new Set(ids);
  const picked = layers.filter((n) => selected.has(n.id));
  const rest = layers.filter((n) => !selected.has(n.id));
  if (direction === "front") return structuredClone([...rest, ...picked]);
  if (direction === "back") return structuredClone([...picked, ...rest]);
  const order = structuredClone(layers);
  const indices = layers.flatMap((n, i) => (selected.has(n.id) ? [i] : []));
  const step = direction === "forward" ? 1 : -1;
  for (const i of step === 1 ? indices.reverse() : indices) {
    const current = order[i];
    const next = order[i + step];
    if (current && next && !selected.has(next.id)) {
      order[i] = next;
      order[i + step] = current;
    }
  }
  return order;
}
export function detach(
  layers: Layer[],
  id: string,
  component: Component,
  ctx: Context,
  newId = uid,
): Layer[] {
  const groupId = newId("group");
  return structuredClone(layers).flatMap((node) =>
    node.id === id && node.type === "component"
      ? detachInstance(node, component, ctx, newId).map((part) => ({ ...part, groupId }))
      : [node],
  );
}
/** The layers with every copy of the component detached. */
export const deleteComponent = (layers: Layer[], component: Component, ctx: Context): Layer[] =>
  layers
    .filter((node) => node.type === "component" && node.component === component.id)
    .reduce((rest, copy) => detach(rest, copy.id, component, ctx), layers);
export function resizeComponent(component: Component, width: number, height: number): Component {
  const w = Math.max(50, Math.min(SIZE, Math.round(width)));
  const h = Math.max(50, Math.min(SIZE, Math.round(height)));
  return {
    ...structuredClone(component),
    size: [w, h],
    elements: component.elements.map<Element>((el) => ({
      ...el,
      ...(typeof el.x === "number" ? { x: el.x + (w - component.size[0]) / 2 } : {}),
      ...(typeof el.y === "number" ? { y: el.y + (h - component.size[1]) / 2 } : {}),
    })),
  };
}
type Files = Record<string, Layer[]>;
function mapElement(el: Element, fn: (value: Value) => Value): Element {
  return {
    ...el,
    ...Object.fromEntries(
      attrsOf(el.type)
        .filter((a) => Object.hasOwn(el, a.key))
        .map((a) => [a.key, fn(el[a.key])]),
    ),
  };
}
const mapFiles = (files: Files, fn: (layer: Layer) => Layer): Files =>
  Object.fromEntries(
    Object.entries(files).map(([key, nodes]) => [key, structuredClone(nodes).map(fn)]),
  );
function uniqueName(items: { name: string }[], label: string, except: string): string {
  const slug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .split("_")
      .filter(Boolean)
      .join("_") || except;
  let next = slug;
  let index = 1;
  while (items.some((v) => v.name === next && v.name !== except)) next = `${slug}_${++index}`;
  return next;
}
export function renameVariable(component: Component, name: string, label: string): Component {
  const next = uniqueName(component.variables, label, name);
  const renamed = structuredClone(component);
  renamed.variables = renamed.variables.map((v) =>
    v.name === name ? { ...v, name: next, label } : v,
  );
  renamed.elements = renamed.elements.map((el) =>
    mapElement(el, (value) => renameRefs(value, `var.${name}`, `var.${next}`)),
  );
  return renamed;
}
/** One variable, whatever its name: its key outlives a rename, and a re-kind is a new identity. */
export interface Identity {
  key: string;
  kind: Kind;
}
/** Which variable each name is. Two names are one variable where copies may hold either. */
export type Identities = Record<string, Identity>;

/** Carries the values copies hold through a component's variable edits. A value follows its
 * variable's rename and is dropped when the variable is removed or changes kind; `kept`
 * remembers what was dropped, so following the undo puts it back. */
export function followVariables(
  layers: Layer[],
  component: string,
  from: Identities,
  to: Identities,
  kept: Map<string, Value>,
): Layer[] {
  const identity = (copy: Copy, at: Identity) => `${copy.id}/${at.key}/${at.kind}`;
  return layers.map((layer) => {
    if (layer.type !== "component" || layer.component !== component) return layer;
    const values = layer.values ?? {};
    for (const at of Object.values(from)) kept.delete(identity(layer, at));
    for (const [name, at] of Object.entries(from))
      if (Object.hasOwn(values, name)) kept.set(identity(layer, at), values[name]);
    const unrelated = Object.entries(values).filter(
      ([name]) => !Object.hasOwn(from, name) && !Object.hasOwn(to, name),
    );
    const followed = Object.entries(to).flatMap(([name, at]) =>
      kept.has(identity(layer, at)) ? [[name, kept.get(identity(layer, at))] as const] : [],
    );
    const next = Object.fromEntries([...unrelated, ...followed]);
    const unchanged =
      Object.keys(next).length === Object.keys(values).length &&
      Object.entries(next).every(([name, value]) => values[name] === value);
    return unchanged ? layer : { ...layer, values: next };
  });
}
export function reKindVariable(component: Component, name: string, kind: Kind): Component {
  const result = structuredClone(component);
  result.variables = result.variables.map((v) =>
    v.name === name && v.kind !== kind ? { ...v, kind, default: KIND_DEFAULTS[kind] } : v,
  );
  return result;
}
export function removeVariable(component: Component, name: string): Component {
  const variable = component.variables.find((v) => v.name === name);
  const fallback = refsIn(variable?.default).length ? undefined : variable?.default;
  const path = `var.${name}`;
  const elements = component.elements.map((el) => {
    const out = { ...el };
    for (const attr of attrsOf(el.type)) {
      if (attr.key === "text")
        out.text = serialize(
          parse(el.text).map((p) => (p.ref === path ? { lit: String(fallback ?? "") } : p)),
        );
      else if (singleRef(el[attr.key]) === path)
        out[attr.key] = variableFallback(fallback, attr.default, attr.factor);
    }
    return out;
  });
  return {
    ...structuredClone(component),
    variables: component.variables.filter((v) => v.name !== name).map((v) => ({ ...v })),
    elements,
  };
}
function variableFallback(value: Value, fallback: Value, factor?: number): Value {
  if (value === null || value === undefined) return fallback;
  return factor && typeof value === "number" ? value / factor : value;
}
export function renameField(fields: Field[], files: Files, name: string, label: string) {
  const next = uniqueName(fields, label, name);
  const rename = (value: Value) =>
    renameRefs(value, `listing.field.${name}`, `listing.field.${next}`);
  return {
    fields: fields.map((f) => ({
      ...f,
      ...(f.name === name ? { name: next, label } : {}),
      value: rename(f.value),
    })),
    files: mapFiles(files, (node) =>
      node.type === "component"
        ? {
            ...node,
            values: Object.fromEntries(
              Object.entries(node.values ?? {}).map(([key, value]) => [key, rename(value)]),
            ),
          }
        : mapElement(node, rename),
    ),
  };
}
export const removeField = (fields: Field[], name: string): Field[] =>
  structuredClone(fields.filter((f) => f.name !== name));
export const reKindField = (fields: Field[], name: string, kind: Kind): Field[] =>
  fields.map((f) =>
    f.name === name && f.kind !== kind ? { ...f, kind, value: KIND_DEFAULTS[kind] } : { ...f },
  );
