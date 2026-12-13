// SPIKE, throwaway. References and presets to concrete elements: the one expansion step. The
// editor, the browser renderer and the Node renderer all call `resolveNodes` before `describe`, so a
// filled preset can't come out differently in two places.
import { attrsOf } from "./model.js";
import { envFor, escapeLit, evaluate, isRef, parse } from "./refs.js";

/** A preset's variables as the evaluator sees them: what each holds on this instance, and where it was written. */
export function varsFor(preset, values = null) {
  return preset.variables.map((v) => {
    const own = values && Object.hasOwn(values, v.name);
    return { ...v, expr: own ? values[v.name] : v.default, where: own ? "instance" : "default" };
  });
}

/** One variable's current value: { value, issues, own } (own: the instance sets it). */
export function variableValue(preset, values, name, ctx) {
  const vars = varsFor(preset, values);
  const v = vars.find((x) => x.name === name);
  const r = evaluate(v.expr, v.kind, { ...envFor(ctx, { where: v.where, vars: [] }) });
  return { ...r, own: v.where === "instance" };
}

/** One element with every reference filled in. Missing values fall back to nothing (images,
 *  colours) or the attribute's default. */
export function resolveElement(el, env, issues = [], where = {}) {
  const out = { ...el };
  for (const a of attrsOf(el.type)) {
    const raw = el[a.key];
    if (a.key === "text") {
      const r = evaluate(raw ?? "", "text", env);
      out.text = r.value;
      issues.push(...r.issues.map((i) => ({ ...i, ...where, attr: a.key })));
      continue;
    }
    if (!isRef(raw)) continue;
    const r = evaluate(raw, a.kind, env);
    issues.push(...r.issues.map((i) => ({ ...i, ...where, attr: a.key })));
    let v = r.value;
    if (v === undefined) v = a.kind === "image" ? null : a.kind === "colour" ? "rgba(0,0,0,0)" : a.default;
    else if (a.factor) v /= a.factor;
    if (a.options && !a.options.some((o) => o.value === v)) v = a.default;
    out[a.key] = v;
  }
  return out;
}

/**
 * Top-level nodes to concrete ones. An instance becomes
 * { type: "group", id, x, y, rotation, scale, width, height, children } with its children filled.
 * ctx = { listing, image, fields }. `draft` (the preset editor): the nodes are that preset's own
 * elements, filled with its defaults. `issues` collects missing values and broken references.
 */
export function resolveNodes(nodes, presets, ctx, { draft = null, issues = [] } = {}) {
  const byId = new Map(presets.map((p) => [p.id, p]));
  const free = draft ? envFor(ctx, { where: "preset", vars: varsFor(draft) }) : envFor(ctx, { where: "free" });
  return nodes.flatMap((node) => {
    if (node.type !== "instance") return [resolveElement(node, free, issues, { node: node.id })];
    const preset = byId.get(node.preset);
    if (!preset) return [];
    const env = envFor(ctx, { where: "preset", vars: varsFor(preset, node.values) });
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
        ...(node.visible === false && { visible: false }),
        children: preset.elements.map((child) => ({ ...resolveElement(child, env, issues, { node: node.id, child: child.id }), id: `${node.id}/${child.id}` })),
      },
    ];
  });
}

/** Distinct problems on one image (or the draft preset): [{ level, message, … }], errors first. */
export function issuesFor(nodes, presets, ctx, opts = {}) {
  const issues = [];
  resolveNodes(nodes, presets, ctx, { ...opts, issues });
  const seen = new Map();
  for (const i of issues) if (!seen.has(i.message)) seen.set(i.message, i);
  return [...seen.values()].sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
}

/** Unlink an instance: its children as plain top-level elements with the values they show now. */
export function detachInstance(node, preset, ctx, newId) {
  const env = envFor(ctx, { where: "preset", vars: varsFor(preset, node.values) });
  const s = node.scale ?? 1;
  const r = ((node.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return preset.elements.map((child) => {
    const filled = resolveElement(child, env);
    if (filled.type === "text") filled.text = escapeLit(filled.text);
    const lx = (filled.x - preset.width / 2) * s;
    const ly = (filled.y - preset.height / 2) * s;
    return {
      ...filled,
      id: newId(child.type),
      x: node.x + lx * cos - ly * sin,
      y: node.y + lx * sin + ly * cos,
      rotation: (filled.rotation ?? 0) + (node.rotation ?? 0),
      scaleX: (filled.scaleX ?? 1) * s,
      scaleY: (filled.scaleY ?? 1) * s,
    };
  });
}

/** For in-place editing of a text in a linked instance: if the template is "fixed{var.v}fixed" and the
 *  edited string keeps the fixed parts, return { name, value } (value as a literal); otherwise null. */
export function tokenEdit(template, edited) {
  const parts = parse(template);
  const refs = parts.filter((p) => p.ref);
  if (refs.length !== 1 || !refs[0].ref.startsWith("var.")) return null;
  const i = parts.indexOf(refs[0]);
  const before = parts.slice(0, i).map((p) => p.lit).join("");
  const after = parts.slice(i + 1).map((p) => p.lit).join("");
  if (!edited.startsWith(before) || !edited.endsWith(after) || edited.length < before.length + after.length) return null;
  return { name: refs[0].ref.slice(4), value: escapeLit(edited.slice(before.length, edited.length - after.length)) };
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
