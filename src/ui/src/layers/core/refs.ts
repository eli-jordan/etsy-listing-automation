import type {
  BoundVariable,
  Context,
  Env,
  Field,
  Issue,
  Kind,
  Layer,
  Sample,
  Value,
  Variable,
  Where,
} from "./types";

export type Part = { lit: string; ref?: never } | { ref: string; lit?: never };
export const REFERENCE_ROOTS = ["listing", "var"] as const;
export function parse(value: unknown): Part[] {
  const text = String(value ?? "");
  const parts: Part[] = [];
  let literal = "";
  let at = 0;
  for (const match of text.matchAll(/\{\{|\{\s*([A-Za-z0-9_.-]+)\s*\}/g)) {
    literal += text.slice(at, match.index);
    at = match.index + match[0].length;
    if (!match[1]) {
      literal += "{";
      continue;
    }
    if (literal) parts.push({ lit: literal });
    parts.push({ ref: match[1] });
    literal = "";
  }
  literal += text.slice(at);
  if (literal) parts.push({ lit: literal });
  return parts;
}
export const escapeLit = (value: unknown) => String(value).replaceAll("{", "{{");
export const serialize = (parts: Part[]) =>
  parts.map((p) => (p.ref ? `{${p.ref}}` : escapeLit(p.lit))).join("");
export const refsIn = (value: unknown) => parse(value).flatMap((p) => (p.ref ? [p.ref] : []));
/** The listing fields an image's layers read, directly or through another field. */
export function fieldsUsed(layers: readonly Layer[], fields: readonly Field[]): Field[] {
  const used = new Set<string>();
  const follow = (value: unknown) => {
    for (const path of refsIn(value)) {
      const field = fields.find((f) => path === `listing.field.${f.name}`);
      if (!field || used.has(field.name)) continue;
      used.add(field.name);
      follow(field.value);
    }
  };
  for (const layer of layers) {
    const values = layer.type === "component" ? Object.values(layer.values ?? {}) : [];
    [...Object.values(layer), ...values].forEach(follow);
  }
  return fields.filter((f) => used.has(f.name));
}
export const singleRef = (value: unknown) =>
  typeof value === "string" ? (/^\{\s*([A-Za-z0-9_.-]+)\s*\}$/.exec(value)?.[1] ?? null) : null;
export const isRef = (value: unknown) => singleRef(value) !== null;
export const refOf = (path: string) => `{${path}}`;
export function renameRefs(value: Value, from: string, to: string): Value {
  if (typeof value !== "string" || !value.includes("{")) return value;
  return serialize(
    parse(value).map((p) =>
      p.ref && (p.ref === from || p.ref.startsWith(`${from}.`))
        ? { ref: to + p.ref.slice(from.length) }
        : p,
    ),
  );
}

export const envFor = (
  ctx: Context,
  { where = "free", vars = [] }: { where?: Where; vars?: BoundVariable[] } = {},
): Env => ({ ctx, where, vars, stack: [] });
export const sampleOf = (ctx: Context) =>
  ctx.listing?.samples?.find((s) => s.id === ctx.image?.sample?.id);
export function designFor(ctx: Context): Value {
  if (ctx.listing?.design !== undefined) return ctx.listing.design;
  const designs = ctx.listing?.designs ?? {};
  const image = ctx.image;
  if (image?.colour && designs[image.colour]) return designs[image.colour];
  if ("on-light" in designs || "on-dark" in designs)
    return image?.tone ? designs[`on-${image.tone}`] : undefined;
  return designs.default;
}
function rawAt(obj: unknown, segments: string[]): Value {
  let value = obj;
  for (const key of segments) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === "object" ? undefined : (value as Value);
}
function readSample(
  ctx: Context,
  sample: Sample | undefined,
  rest: string[],
  proof?: string,
): Value {
  if (!sample) return undefined;
  const key = rest.join(".");
  if (key === "label") return sample.label;
  if (key === "proof") return (proof && sample.proofs[proof]) || Object.values(sample.proofs)[0];
  const question =
    key === "first_image"
      ? ctx.listing?.questions?.find((q) => q.type === "photo")
      : ctx.listing?.questions?.find((q) => `answer.${q.fills}` === key);
  return question ? sample.answers[question.id] : undefined;
}
function readListing(path: string, ctx: Context): Value {
  const [, key, ...rest] = path.split(".");
  const fixed: Record<string, Value> = {
    name: ctx.listing?.name,
    title: ctx.listing?.title,
    lead: ctx.listing?.lead,
    section: ctx.listing?.section,
    design: designFor(ctx),
    "image.colour": ctx.image?.colourName,
    "image.colour_hex": ctx.image?.colourHex,
  };
  if (key === "sample") return readSample(ctx, sampleOf(ctx), rest, ctx.image?.sample?.proof);
  if (key === "samples")
    return readSample(
      ctx,
      ctx.listing?.samples?.find((s) => s.id === rest[0]),
      rest.slice(1),
    );
  if (key === "raw") return rawAt(ctx.listing?.raw, rest);
  if (key === "design" && rest.length) return ctx.listing?.designs?.[rest.join(".")];
  return fixed[[key, ...rest].join(".")];
}
interface RefInfo {
  type: Kind;
  label: string;
  group: string;
  scope: string;
  raw?: boolean;
}
const info = (type: Kind, label: string, group = "Listing", scope = "basic"): RefInfo => ({
  type,
  label,
  group,
  scope,
});
const FIXED: Record<string, RefInfo> = {
  "listing.name": info("text", "Listing name"),
  "listing.title": info("text", "Listing title"),
  "listing.lead": info("text", "Description lead"),
  "listing.section": info("text", "Section"),
  "listing.design": info("image", "Design"),
  "listing.design.on-light": info("image", "Design · light shirts"),
  "listing.design.on-dark": info("image", "Design · dark shirts"),
  "listing.image.colour": info("text", "Shirt colour", "This image"),
  "listing.image.colour_hex": info("colour", "Shirt colour swatch", "This image"),
};
function sampleInfo(rest: string[], ctx: Context, prefix: string, group: string): RefInfo | null {
  const builtIn: Record<string, RefInfo> = {
    label: info("text", "Sample name"),
    proof: info("image", "Sample proof"),
    first_image: info("image", "First photo"),
  };
  const question = ctx.listing?.questions?.find((q) => `answer.${q.fills}` === rest.join("."));
  const result =
    builtIn[rest.join(".")] ??
    (question &&
      info(question.type === "photo" ? "image" : "text", question.label, group, "sample"));
  return result ? { ...result, label: prefix + result.label, group } : null;
}
export function describeRef(path: string, ctx: Context, vars: Variable[] = []): RefInfo | null {
  if (FIXED[path]) return FIXED[path];
  const [root, key = "", ...rest] = path.split(".");
  if (root === "var") {
    const variable = vars.find((v) => v.name === key);
    return variable && !rest.length
      ? info(variable.kind, variable.label, "Variables", "var")
      : null;
  }
  return root === "listing" ? describeListing(key, rest, ctx) : null;
}
function describeListing(key: string, rest: string[], ctx: Context): RefInfo | null {
  if (key === "sample") return sampleInfo(rest, ctx, "", "Sample on this image");
  if (key === "samples") {
    const sample = ctx.listing?.samples?.find((s) => s.id === rest[0]);
    return sample ? sampleInfo(rest.slice(1), ctx, `${sample.label} · `, "Samples") : null;
  }
  if (key === "field") {
    const field = ctx.fields?.find((f) => f.name === rest.join("."));
    return field ? info(field.kind, field.label, "Listing fields", "field") : null;
  }
  return key === "raw" && rest.length
    ? { ...info("text", rest.join("."), "Raw listing data", "raw"), raw: true }
    : null;
}
export function coerce(value: Value, kind: Kind): Value {
  if (value === undefined || value === null || value === "") return undefined;
  return COERCE[kind](value);
}
const COERCE: Record<Kind, (v: Exclude<Value, null | undefined>) => Value> = {
  text: (v) => (typeof v === "boolean" ? undefined : String(v)),
  number: (v) => (Number.isFinite(Number(String(v).trim())) ? Number(v) : undefined),
  colour: (v) =>
    typeof v === "string" && /^#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(v.trim())
      ? v.trim()
      : undefined,
  image: (v) => (typeof v === "string" ? v : undefined),
  font: (v) => (typeof v === "string" ? v.trim() || undefined : undefined),
  visible: (v) => (typeof v === "number" ? v !== 0 : visibility[String(v).trim().toLowerCase()]),
};
const visibility: Record<string, boolean> = Object.fromEntries([
  ...["true", "yes", "1", "show", "shown", "on"].map((v) => [v, true]),
  ...["false", "no", "0", "hide", "hidden", "off"].map((v) => [v, false]),
]);
export function fits(
  refKind: Kind,
  slot: Kind,
  { raw = false, value }: { raw?: boolean; value?: Value } = {},
): boolean {
  if (slot === "text") return ["text", "number", "colour", "font"].includes(refKind);
  if (slot === "font") return refKind === "font" || refKind === "text";
  return (
    refKind === slot ||
    (raw && ["number", "colour"].includes(slot) && coerce(value, slot) !== undefined)
  );
}
export function allowed(path: string, where: Where): boolean {
  const [root, key = "", rest] = path.split(".");
  if (where === "component") return root === "var";
  if (root !== "listing") return false;
  if (where !== "default") return true;
  return (
    ["name", "title", "lead", "section", "design", "image"].includes(key) ||
    (key === "sample" &&
      ["label", "proof", "first_image"].includes(rest ?? "") &&
      path.split(".").length === 3)
  );
}
const problem = (
  issues: Issue[],
  level: Issue["level"],
  code: string,
  path: string,
  label: string,
  message: string,
) => {
  issues.push({ level, code, path, label, message });
};
function named(
  id: string,
  label: string,
  expr: Value,
  kind: Kind,
  env: Env,
  issues: Issue[],
): Value {
  if (env.stack.includes(id)) {
    problem(
      issues,
      "error",
      "cycle",
      id,
      label,
      `${label} refers back to itself (${[...env.stack, id].join(" → ")})`,
    );
    return undefined;
  }
  return evaluateInto(expr, kind, { ...env, stack: [...env.stack, id] }, issues);
}
function scopeMessage(path: string, label: string, where: Where): string {
  if (where === "component") return `${label} can't be used inside a graphic component`;
  if (where === "default") return `${label} can't be used in a variable's default`;
  return path.startsWith("var.")
    ? `${refOf(path)} works only inside a graphic component`
    : `Unknown reference ${refOf(path)}`;
}
function lookup(path: string, env: Env, issues: Issue[]): Value {
  const meta = describeRef(path, env.ctx, env.vars);
  const label = meta?.label ?? path;
  if (!allowed(path, env.where)) {
    const message = scopeMessage(path, meta?.label ?? refOf(path), env.where);
    problem(issues, "error", "scope", path, label, message);
    return undefined;
  }
  if (!meta) return unknownRef(path, issues);
  return readKnown(path, env, issues, label);
}
function unknownRef(path: string, issues: Issue[]): undefined {
  const missing = /^listing\.(sample|samples|field)\./.test(path);
  const label = path.split(".").at(-1)?.replaceAll("_", " ") ?? path;
  problem(
    issues,
    missing ? "warning" : "error",
    missing ? "missing" : "unknown",
    path,
    label,
    missing ? `${label} has no value on this listing` : `Unknown reference {${path}}`,
  );
  return undefined;
}
function readKnown(path: string, env: Env, issues: Issue[], label: string): Value {
  if (path.startsWith("var.")) {
    const variable = env.vars.find((v) => `var.${v.name}` === path);
    return (
      variable &&
      named(path, label, variable.expr, variable.kind, { ...env, where: variable.where }, issues)
    );
  }
  if (path.startsWith("listing.field.")) {
    const field = env.ctx.fields?.find((f) => `listing.field.${f.name}` === path);
    return field && named(path, label, field.value, field.kind, { ...env, where: "field" }, issues);
  }
  const value = readListing(path, env.ctx);
  if (value === undefined || value === null || value === "")
    problem(issues, "warning", "missing", path, label, `${label} has no value on this listing`);
  return value;
}
function evaluateInto(expr: Value, kind: Kind, env: Env, issues: Issue[]): Value {
  if (kind === "text")
    return parse(expr)
      .map((p) => (p.ref ? (coerce(lookup(p.ref, env, issues), "text") ?? "") : p.lit))
      .join("");
  const path = singleRef(expr);
  if (!path) return coerce(expr, kind);
  const raw = lookup(path, env, issues);
  const value = coerce(raw, kind);
  if (value === undefined && raw !== undefined && raw !== null && raw !== "")
    problem(issues, "warning", "type", path, path, `{${path}} isn't a ${kind}`);
  return value;
}
export function evaluate(expr: Value, kind: Kind, env: Env): { value: Value; issues: Issue[] } {
  const issues: Issue[] = [];
  return { value: evaluateInto(expr, kind, env, issues), issues };
}
/** How a reference's chip is marked. */
export function markOf(issues: Issue[]): "ok" | "missing" | "error" {
  if (issues.some((issue) => issue.level === "error")) return "error";
  return issues.length ? "missing" : "ok";
}
function rawPaths(value: unknown, prefix = "listing.raw", depth = 0): string[] {
  if (depth > 5 || value === null || value === undefined) return [];
  if (typeof value !== "object") return String(value).length < 400 ? [prefix] : [];
  return Object.entries(value).flatMap(([key, child]) =>
    /^[A-Za-z0-9_-]+$/.test(key) ? rawPaths(child, `${prefix}.${key}`, depth + 1) : [],
  );
}
function listingPaths(ctx: Context): string[] {
  const answers = ctx.listing?.questions?.map((q) => `answer.${q.fills}`) ?? [];
  const sampleKeys = ["label", "proof", "first_image", ...answers];
  return [
    ...Object.keys(FIXED),
    ...sampleKeys.map((k) => `listing.sample.${k}`),
    ...(ctx.listing?.samples ?? []).flatMap((s) =>
      sampleKeys.map((k) => `listing.samples.${s.id}.${k}`),
    ),
    ...(ctx.fields ?? []).map((f) => `listing.field.${f.name}`),
    ...rawPaths(ctx.listing?.raw),
  ];
}
export function catalogue({
  ctx,
  where,
  slot,
  vars = [],
}: {
  ctx: Context;
  where: Where;
  slot?: Kind;
  vars?: BoundVariable[];
}) {
  const paths = where === "component" ? vars.map((v) => `var.${v.name}`) : listingPaths(ctx);
  return paths.flatMap((path) => {
    const meta = describeRef(path, ctx, vars);
    if (!meta || !allowed(path, where)) return [];
    const { value } = evaluate(refOf(path), meta.type, envFor(ctx, { where, vars }));
    return slot && !fits(meta.type, slot, { raw: meta.raw ?? false, value })
      ? []
      : [{ path, ...meta, value }];
  });
}
