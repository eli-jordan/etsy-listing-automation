// SPIKE, throwaway. References: `{listing.name}` in text, or one whole `{…}` as a non-text value.
// Parsing, the catalogue of references a context may use, and typed evaluation with cycle checks.
// Pure data; the editor, the browser renderer and the Node renderer all resolve through here.
//
// Syntax
//   "Hi {listing.sample.answer.name}!"   text: references inline; `{{` writes a literal `{`
//   "{var.tilt}"                  any other value: a literal, or exactly one reference
//
// Types: text, number, colour, image, visible (show/hide). A reference fits a slot when its type
// can be used there (text takes anything that can be shown as text).

export const TYPES = ["text", "number", "colour", "image", "visible"];
export const TYPE_LABELS = { text: "Text", number: "Number", colour: "Colour", image: "Image", font: "Font", visible: "Show / hide" };

const PATH = /^[A-Za-z0-9_.\-]+$/;
const SINGLE = /^\{\s*([A-Za-z0-9_.\-]+)\s*\}$/;

/** A template's parts: [{ lit }, { ref }]. A lone `{` that starts no reference stays literal. */
export function parse(str) {
  const s = String(str ?? "");
  const parts = [];
  let lit = "";
  const flush = () => {
    if (lit) parts.push({ lit });
    lit = "";
  };
  for (let i = 0; i < s.length; ) {
    if (s[i] === "{") {
      if (s[i + 1] === "{") {
        lit += "{";
        i += 2;
        continue;
      }
      const end = s.indexOf("}", i + 1);
      const inner = end < 0 ? "" : s.slice(i + 1, end).trim();
      if (inner && PATH.test(inner)) {
        flush();
        parts.push({ ref: inner });
        i = end + 1;
        continue;
      }
    }
    lit += s[i++];
  }
  flush();
  return parts;
}

export const escapeLit = (s) => String(s).replaceAll("{", "{{");
export const serialize = (parts) => parts.map((p) => (p.ref ? `{${p.ref}}` : escapeLit(p.lit))).join("");
export const refsIn = (str) => (typeof str === "string" ? parse(str).filter((p) => p.ref).map((p) => p.ref) : []);
/** The path when the value is exactly one reference, else null. */
export const singleRef = (v) => (typeof v === "string" ? SINGLE.exec(v)?.[1] ?? null : null);
export const isRef = (v) => singleRef(v) !== null;
export const refOf = (path) => `{${path}}`;

/** Rename references whose path starts with `from` (e.g. "var.caption") to `to`, in a template or value. */
export function renameRefs(str, from, to) {
  if (typeof str !== "string" || !str.includes("{")) return str;
  return serialize(parse(str).map((p) => (p.ref && (p.ref === from || p.ref.startsWith(`${from}.`)) ? { ref: to + p.ref.slice(from.length) } : p)));
}

// ---- reading listing data -------------------------------------------------------------------------

/** ctx = { listing, image, fields } (fixture listing, gallery image, the listing's fields). */
export function sampleOf(ctx) {
  const samples = ctx?.listing?.samples ?? [];
  const id = ctx?.image?.sample?.id;
  return id ? samples.find((s) => s.id === id) ?? null : samples[0] ?? null;
}

const questionByFills = (listing, fills) => (listing?.questions ?? []).find((q) => q.fills === fills);

/** The listing's first photo question, by question order. */
const firstPhotoQuestion = (listing) => (listing?.questions ?? []).find((q) => q.type === "photo");

/** A sample's answer to a question: the photo for a photo question, else the typed answer. */
function answerTo(sample, q) {
  if (!sample || !q) return undefined;
  return q.type === "photo" ? sample.photo ?? undefined : sample.answers[q.id];
}

/** A sample reference after the sample: ["label"], ["proof"], ["first_image"] or ["answer", fills]. */
function readSample(listing, sample, rest, proofId) {
  if (!sample) return undefined;
  const [k, fills] = rest;
  if (rest.length === 1 && k === "label") return sample.label;
  if (rest.length === 1 && k === "proof") return sample.proofs[proofId] ?? Object.values(sample.proofs)[0];
  if (rest.length === 1 && k === "first_image") return answerTo(sample, firstPhotoQuestion(listing));
  if (rest.length === 2 && k === "answer") return answerTo(sample, questionByFills(listing, fills));
  return undefined;
}

/** The design printed on this image's shirt colour, as the real app picks it (artwork.resolve). */
export function designFor(listing, image) {
  const d = listing?.designs ?? {};
  if (image?.colour && d[image.colour]) return d[image.colour];
  if ("on-light" in d || "on-dark" in d) return image?.tone ? d[image.tone === "dark" ? "on-dark" : "on-light"] : undefined;
  return d.default ?? listing?.design ?? undefined;
}

function rawAt(obj, segs) {
  let v = obj;
  for (const s of segs) {
    if (v === null || typeof v !== "object") return undefined;
    v = v[s];
  }
  return v !== null && typeof v === "object" ? undefined : v;
}

/** A listing reference's static facts: { type, label, group, scope } or null when unknown. */
export function describeRef(path, ctx, vars = null) {
  const seg = path.split(".");
  if (seg[0] === "var") {
    const v = vars?.find((x) => x.name === seg[1]);
    return v && seg.length === 2 ? { type: v.kind, label: v.label, group: "Variables", scope: "var" } : null;
  }
  if (seg[0] !== "listing") return null;
  const listing = ctx?.listing;
  const [, a, b] = seg;
  const fixed = {
    name: ["text", "Listing name"],
    title: ["text", "Listing title"],
    lead: ["text", "Description lead"],
    section: ["text", "Section"],
  };
  if (seg.length === 2 && fixed[a]) return { type: fixed[a][0], label: fixed[a][1], group: "Listing", scope: "basic" };
  if (a === "design" && seg.length === 2) return { type: "image", label: "Design", group: "Listing", scope: "basic" };
  if (a === "design" && seg.length === 3 && (b === "on-light" || b === "on-dark"))
    return { type: "image", label: b === "on-light" ? "Design · light shirts" : "Design · dark shirts", group: "Listing", scope: "basic" };
  if (a === "image" && seg.length === 3 && b === "colour") return { type: "text", label: "Shirt colour", group: "This image", scope: "basic" };
  if (a === "image" && seg.length === 3 && b === "colour_hex") return { type: "colour", label: "Shirt colour swatch", group: "This image", scope: "basic" };
  // rest = what follows the sample: label | proof | first_image | answer.<fills>
  const sampleRef = (rest, prefix) => {
    const [k, fills] = rest;
    if (rest.length === 1 && k === "label") return { type: "text", label: `${prefix}sample name`, scope: "basic" };
    if (rest.length === 1 && k === "proof") return { type: "image", label: `${prefix}sample proof`, scope: "basic" };
    if (rest.length === 1 && k === "first_image") return { type: "image", label: `${prefix}first photo`, scope: "basic" };
    if (rest.length !== 2 || k !== "answer") return null;
    const q = questionByFills(listing, fills);
    if (!q) return null;
    return { type: q.type === "photo" ? "image" : "text", label: `${prefix}${q.label}`, scope: "sample" };
  };
  if (a === "sample") {
    const r = sampleRef(seg.slice(2), "");
    return r && { ...r, label: cap(r.label), group: "Sample on this image" };
  }
  if (a === "samples") {
    const sample = listing?.samples?.find((s) => s.id === b);
    const r = sample && sampleRef(seg.slice(3), `${sample.label} · `);
    return r && { ...r, group: "Samples", scope: "sample" };
  }
  if (a === "field" && seg.length === 3) {
    const f = ctx?.fields?.find((x) => x.name === b);
    return f ? { type: f.kind, label: f.label, group: "Listing fields", scope: "field" } : null;
  }
  if (a === "raw" && seg.length >= 3) return { type: "text", label: seg.slice(2).join("."), group: "Raw listing data", scope: "raw", raw: true };
  return null;
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The value behind a listing reference (no fields or variables), or undefined. */
function readListing(path, ctx) {
  const seg = path.split(".");
  const listing = ctx?.listing;
  const image = ctx?.image;
  if (!listing) return undefined;
  const [, a, b] = seg;
  if (seg.length === 2) {
    if (a === "name") return listing.shortTitle;
    if (a === "title") return listing.title;
    if (a === "lead") return listing.lead;
    if (a === "section") return listing.section;
    if (a === "design") return designFor(listing, image);
  }
  if (a === "design" && (b === "on-light" || b === "on-dark")) return listing.designs?.[b];
  if (a === "image" && b === "colour") return image?.colourName;
  if (a === "image" && b === "colour_hex") return image?.colourHex;
  if (a === "sample") return readSample(listing, sampleOf(ctx), seg.slice(2), image?.sample?.proof);
  if (a === "samples") {
    const sample = listing.samples?.find((s) => s.id === b);
    return readSample(listing, sample, seg.slice(3), Object.keys(sample?.proofs ?? {})[0]);
  }
  if (a === "raw") return rawAt(listing.raw, seg.slice(2));
  return undefined;
}

// ---- coercion -------------------------------------------------------------------------------------

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** A value as the given type, or undefined when it can't be one. */
export function coerce(value, type) {
  if (value === undefined || value === null || value === "") return undefined;
  if (type === "text") return typeof value === "boolean" ? undefined : String(value);
  if (type === "number") {
    const n = typeof value === "number" ? value : Number(String(value).trim());
    return Number.isFinite(n) ? n : undefined;
  }
  if (type === "colour") return typeof value === "string" && HEX.test(value.trim()) ? value.trim() : undefined;
  if (type === "image") return typeof value === "string" ? value : undefined;
  if (type === "font") return typeof value === "string" && value.trim() ? value.trim() : undefined;
  if (type === "visible") {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") return value !== 0;
    const t = String(value).trim().toLowerCase();
    if (["true", "yes", "1", "show", "shown", "on"].includes(t)) return true;
    if (["false", "no", "0", "hide", "hidden", "off"].includes(t)) return false;
    return undefined;
  }
  return value;
}

/** Can a reference of `refType` fill a slot of `slot` type? `value` lets raw data fit when it parses. */
export function fits(refType, slot, { raw = false, value } = {}) {
  if (slot === "text") return refType === "text" || refType === "number" || refType === "colour" || refType === "font";
  // A font slot takes a font, or text that names one (a listing field, an answer).
  if (slot === "font") return refType === "font" || refType === "text";
  if (refType === slot) return true;
  if (raw && (slot === "number" || slot === "colour")) return coerce(value, slot) !== undefined;
  return false;
}

// ---- contexts and the catalogue ---------------------------------------------------------------------

/**
 * Where an expression is written decides which references it may use:
 *   free      an element on an image: any listing.*
 *   instance  a preset instance's value on an image: any listing.*
 *   field     a listing field's value: any listing.* (fields included; cycles are errors)
 *   default   a preset variable's default: only what every listing has
 *   preset    an element inside a preset: only {var.*}
 */
export function allowed(path, where) {
  const info = path.split(".");
  if (where === "preset") return info[0] === "var";
  if (info[0] !== "listing") return false;
  if (where === "default") {
    const [, a, b] = info;
    if (["name", "title", "lead", "section", "design", "image"].includes(a)) return true;
    return a === "sample" && info.length === 3 && ["label", "proof", "first_image"].includes(b);
  }
  return true;
}

function flatten(obj, prefix, out, depth = 0) {
  if (depth > 5 || obj === null || obj === undefined) return;
  if (typeof obj !== "object") {
    if (String(obj).length && String(obj).length < 400) out.push([prefix, obj]);
    return;
  }
  for (const [k, v] of Object.entries(obj)) if (PATH.test(String(k))) flatten(v, `${prefix}.${k}`, out, depth + 1);
}

/**
 * Every reference a context may use, for pickers: [{ path, label, type, group, value }].
 * `slot` filters to references that fit; `vars` are the preset's variables (preset context).
 */
export function catalogue({ ctx, where, slot = null, vars = [] }) {
  const paths = [];
  if (where === "preset") for (const v of vars) paths.push(`var.${v.name}`);
  else {
    paths.push("listing.name", "listing.title", "listing.lead", "listing.section", "listing.design");
    const designs = ctx?.listing?.designs ?? {};
    if ("on-light" in designs) paths.push("listing.design.on-light");
    if ("on-dark" in designs) paths.push("listing.design.on-dark");
    paths.push("listing.image.colour", "listing.image.colour_hex");
    const qs = ctx?.listing?.questions ?? [];
    const builtIn = ["label", "proof", "first_image"];
    const answers = qs.map((q) => `answer.${q.fills}`);
    for (const f of answers) paths.push(`listing.sample.${f}`);
    if (ctx?.listing?.samples?.length || where === "default") for (const f of builtIn) paths.push(`listing.sample.${f}`);
    for (const s of ctx?.listing?.samples ?? []) for (const f of [...answers, ...builtIn]) paths.push(`listing.samples.${s.id}.${f}`);
    for (const f of ctx?.fields ?? []) paths.push(`listing.field.${f.name}`);
    const raw = [];
    flatten(ctx?.listing?.raw, "listing.raw", raw);
    for (const [p] of raw) paths.push(p);
  }
  const out = [];
  for (const path of paths) {
    if (!allowed(path, where)) continue;
    const info = describeRef(path, ctx, vars);
    if (!info) continue;
    const r = evaluate(refOf(path), info.type === "text" || info.raw ? "text" : info.type, envFor(ctx, { where, vars }));
    if (slot && !fits(info.type, slot, { raw: info.raw, value: r.value })) continue;
    out.push({ path, ...info, value: r.value });
  }
  return out;
}

// ---- evaluation -------------------------------------------------------------------------------------

/**
 * env = { ctx, where, vars: [{ name, label, kind, expr, where }], stack }
 * A variable's `expr` is what it holds right now (an instance value or its default), with the
 * context that expression was written in.
 */
export function envFor(ctx, { where = "free", vars = [] } = {}) {
  return { ctx, where, vars, stack: [] };
}

/** An issue: { level: "warning" | "error", code, path, label, message }. */
function issue(level, code, path, label, message) {
  return { level, code, path, label, message };
}

function lookup(path, env, issues) {
  const seg = path.split(".");
  const info = describeRef(path, env.ctx, env.vars);
  if (!allowed(path, env.where)) {
    const msg =
      env.where === "preset"
        ? `{${path}} can't be used inside a preset: use one of its variables`
        : env.where === "default"
          ? `${info?.label ?? path} isn't on every listing, so a default can't use it`
          : `{${path}} isn't a listing reference`;
    issues.push(issue("error", "scope", path, info?.label ?? path, msg));
    return { value: undefined, type: info?.type ?? "text" };
  }
  if (seg[0] === "var") {
    const v = env.vars.find((x) => x.name === seg[1]);
    if (!v) {
      issues.push(issue("error", "unknown", path, path, `There's no variable "${seg[1]}"`));
      return { value: undefined, type: "text" };
    }
    return { value: named(`var:${v.name}`, v.label, v.expr, v.kind, { ...env, where: v.where ?? "default" }, issues), type: v.kind };
  }
  if (!info) {
    const what =
      seg[1] === "field"
        ? `There's no field "${seg[2]}" on this listing`
        : seg[1] === "samples"
          ? `There's no sample "${seg[2]}" on this listing`
          : seg[1] === "sample" && seg.at(-1)
            ? `${cap(seg.at(-1).replaceAll("_", " "))} has no value on this listing`
            : `Unknown reference {${path}}`;
    // A sample answer or field another listing has: missing data, not a broken reference.
    issues.push(issue(seg[1] === "sample" || seg[1] === "samples" || seg[1] === "field" ? "warning" : "error", seg[1] === "sample" ? "missing" : "unknown", path, path, what));
    return { value: undefined, type: "text" };
  }
  if (seg[1] === "field") {
    const f = env.ctx.fields.find((x) => x.name === seg[2]);
    return { value: named(`field:${f.name}`, f.label, f.value, f.kind, { ...env, where: "field" }, issues), type: f.kind };
  }
  const value = readListing(path, env.ctx);
  if (value === undefined || value === null || value === "")
    issues.push(issue("warning", "missing", path, info.label, `${info.label} has no value on this listing`));
  return { value, type: info.type, raw: info.raw };
}

/** A field's or variable's expression, guarded against cycles. */
function named(id, label, expr, kind, env, issues) {
  if (env.stack.includes(id)) {
    const chain = [...env.stack.slice(env.stack.indexOf(id)), id].map((x) => x.split(":")[1]);
    issues.push(issue("error", "cycle", id, label, `${label} refers back to itself (${chain.join(" → ")})`));
    return undefined;
  }
  return evaluateInto(expr, kind, { ...env, stack: [...env.stack, id] }, issues);
}

function evaluateInto(expr, kind, env, issues) {
  if (kind === "text") {
    if (typeof expr !== "string") return expr === undefined || expr === null ? "" : String(expr);
    return parse(expr)
      .map((p) => {
        if (!p.ref) return p.lit;
        const r = lookup(p.ref, env, issues);
        return coerce(r.value, "text") ?? "";
      })
      .join("");
  }
  const path = singleRef(expr);
  if (!path) return coerce(expr, kind);
  const r = lookup(path, env, issues);
  const v = coerce(r.value, kind);
  if (v === undefined && r.value !== undefined && r.value !== null && r.value !== "")
    issues.push(issue("warning", "type", path, describeRef(path, env.ctx, env.vars)?.label ?? path, `{${path}} isn't a ${TYPE_LABELS[kind].toLowerCase()}`));
  return v;
}

/** An expression's value as `kind`: { value, issues }. Missing text is "", other missing values undefined. */
export function evaluate(expr, kind, env) {
  const issues = [];
  const value = evaluateInto(expr, kind, env, issues);
  return { value, issues };
}

/** Problems in one expression without needing its value (for field and variable editors). */
export const issuesOf = (expr, kind, env) => evaluate(expr, kind, env).issues;
