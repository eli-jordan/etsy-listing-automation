import { attrsOf, numberOf, uid, type Attribute } from "./model";
import { envFor, escapeLit, evaluate, isRef, parse } from "./refs";
import type {
  BoundVariable,
  Component,
  Context,
  Copy,
  Element,
  Env,
  Group,
  Issue,
  Layer,
  Resolved,
  Value,
} from "./types";

export const varsFor = (
  component: Component,
  values: Record<string, Value> = {},
): BoundVariable[] =>
  component.variables.map((v) => ({
    ...v,
    expr: Object.hasOwn(values, v.name) ? values[v.name] : v.default,
    where: Object.hasOwn(values, v.name) ? "instance" : "default",
  }));
export function variableValue(
  component: Component,
  values: Record<string, Value>,
  name: string,
  ctx: Context,
) {
  const variable = varsFor(component, values).find((v) => v.name === name);
  if (!variable) throw new Error(`Unknown variable ${name}`);
  return {
    ...evaluate(variable.expr, variable.kind, envFor(ctx, { where: variable.where })),
    own: variable.where === "instance",
  };
}
export function resolveElement(
  el: Element,
  env: Env,
  issues: Issue[] = [],
  where: { node?: string; child?: string } = {},
): Element {
  return evaluate(el.visible ?? true, "visible", env).value === false
    ? { ...el, visible: false }
    : fillElement(el, env, issues, where);
}
/** Fills in every value, hidden or not: a detached part must stand without its component. */
function fillElement(
  el: Element,
  env: Env,
  issues: Issue[] = [],
  where: { node?: string; child?: string } = {},
): Element {
  const out = { ...el };
  delete out.locked;
  for (const attr of attrsOf(el.type)) {
    const raw = el[attr.key];
    if (attr.key !== "text" && !isRef(raw)) {
      out[attr.key] = raw ?? attr.default;
      continue;
    }
    const result = evaluate(raw, attr.kind, env);
    issues.push(...result.issues.map((i) => ({ ...i, ...where, attr: attr.key })));
    out[attr.key] = resolvedValue(result.value, attr);
  }
  return out;
}
function resolvedValue(raw: Value, attr: Attribute): Value {
  if (raw === undefined) {
    if (attr.kind === "image") return null;
    return attr.kind === "colour" ? "rgba(0,0,0,0)" : attr.default;
  }
  const value = attr.factor && typeof raw === "number" ? raw / attr.factor : raw;
  return attr.options && !attr.options.some((o) => o.value === value) ? attr.default : value;
}
function resolveCopy(node: Copy, component: Component, ctx: Context, issues: Issue[]): Group {
  const env = envFor(ctx, { where: "component", vars: varsFor(component, node.values) });
  return {
    id: node.id,
    type: "group",
    x: node.x,
    y: node.y,
    rotation: node.rotation ?? 0,
    scale: node.scale ?? 1,
    width: component.size[0],
    height: component.size[1],
    children: component.elements
      .map<Element>((child) => ({
        ...resolveElement(child, env, issues, { node: node.id, child: child.id }),
        id: `${node.id}/${child.id}`,
      }))
      .filter((child) => child.visible !== false),
  };
}
export interface ResolveOptions {
  draft?: Component;
  issues?: Issue[];
}
export function resolveNodes(
  nodes: Layer[],
  components: Component[],
  ctx: Context,
  { draft, issues = [] }: ResolveOptions = {},
): Resolved[] {
  const env = draft ? envFor(ctx, { where: "component", vars: varsFor(draft) }) : envFor(ctx);
  return nodes.flatMap<Resolved>((node) => {
    if (node.visible === false) return [];
    if (node.type !== "component") {
      const filled = resolveElement(node, env, issues, { node: node.id });
      return filled.visible === false ? [] : [filled];
    }
    const component = components.find((c) => c.id === node.component);
    if (component) return [resolveCopy(node, component, ctx, issues)];
    issues.push({
      level: "error",
      code: "component",
      path: node.component,
      label: node.component,
      message: `Unknown component ${node.component}`,
      node: node.id,
    });
    return [];
  });
}
export function issuesFor(
  nodes: Layer[],
  components: Component[],
  ctx: Context,
  opts: ResolveOptions = {},
): Issue[] {
  const issues: Issue[] = [];
  resolveNodes(nodes, components, ctx, { ...opts, issues });
  const distinct = new Map(issues.map((i) => [i.message, i]));
  return [...distinct.values()].sort((a, b) => a.level.localeCompare(b.level));
}
export const fontWeightOf = (el: Element) => (Number(el.fontWeight) >= 600 ? 700 : 400);
export function needs(resolved: Resolved[]) {
  const elements = resolved.flatMap((node) => (node.type === "group" ? node.children : [node]));
  const srcs = new Set<string>();
  const fonts = new Map<string, { family: string; weight: number }>();
  for (const el of elements) {
    if ((el.type === "image" || el.type === "art") && typeof el.src === "string") srcs.add(el.src);
    if (el.type === "text" && typeof el.fontFamily === "string")
      fonts.set(`${el.fontFamily}|${fontWeightOf(el)}`, {
        family: el.fontFamily,
        weight: fontWeightOf(el),
      });
  }
  return { srcs: [...srcs], fonts: [...fonts.values()] };
}
export function detachInstance(
  node: Copy,
  component: Component,
  ctx: Context,
  newId = uid,
): Element[] {
  const env = envFor(ctx, { where: "component", vars: varsFor(component, node.values) });
  const scale = node.scale ?? 1;
  const radians = ((node.rotation ?? 0) * Math.PI) / 180;
  return component.elements.map((child) => {
    const filled = fillElement(child, env);
    const x = (numberOf(filled, "x") - component.size[0] / 2) * scale;
    const y = (numberOf(filled, "y") - component.size[1] / 2) * scale;
    return {
      ...filled,
      id: newId(child.type),
      ...(filled.type === "text" ? { text: escapeLit(filled.text) } : {}),
      ...(node.visible === false ? { visible: false } : {}),
      ...(node.locked ? { locked: true } : {}),
      x: node.x + x * Math.cos(radians) - y * Math.sin(radians),
      y: node.y + x * Math.sin(radians) + y * Math.cos(radians),
      rotation: numberOf(filled, "rotation") + (node.rotation ?? 0),
      scaleX: numberOf(filled, "scaleX", 1) * scale,
      scaleY: numberOf(filled, "scaleY", 1) * scale,
    };
  });
}
export function tokenEdit(template: string, edited: string) {
  const parts = parse(template);
  const references = parts.filter((p) => p.ref);
  const reference = references[0];
  if (references.length !== 1 || !reference?.ref?.startsWith("var.")) return null;
  const index = parts.indexOf(reference);
  const before = parts
    .slice(0, index)
    .map((p) => p.lit)
    .join("");
  const after = parts
    .slice(index + 1)
    .map((p) => p.lit)
    .join("");
  if (
    !edited.startsWith(before) ||
    !edited.endsWith(after) ||
    edited.length < before.length + after.length
  )
    return null;
  return {
    name: reference.ref.slice(4),
    value: escapeLit(edited.slice(before.length, edited.length - after.length)),
  };
}
