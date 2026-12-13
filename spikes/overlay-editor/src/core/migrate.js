// SPIKE, throwaway. Old saved projects (variables with a "from listing" source, `bind` maps and
// {{token}} text) to the reference model, so saved images keep their look.
import { SEED_FIELDS, SEED_IMAGES, SEED_PRESETS } from "./seeds.js";
import { allowed, escapeLit, parse, refOf, sampleOf, serialize } from "./refs.js";

export const VERSION = 4;

const OLD_TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** An old variable source as a reference path, given the listing (for sample answers). */
function sourcePath(source, listing) {
  if (!source) return null;
  const simple = {
    "listing.shortTitle": "listing.name",
    "listing.title": "listing.title",
    "listing.design": "listing.design",
    "entry.colourName": "listing.image.colour",
    "sample.label": "listing.sample.label",
    "sample.proof": "listing.sample.proof",
  };
  if (simple[source]) return simple[source];
  if (source === "sample.photo") {
    const q = listing?.questions?.find((x) => x.type === "photo");
    return q ? `listing.sample.answer.${q.fills}` : null;
  }
  if (source.startsWith("sample.answer:")) {
    const q = listing?.questions?.find((x) => x.id === source.slice("sample.answer:".length));
    return q ? `listing.sample.answer.${q.fills}` : null;
  }
  return null;
}

/** An old template: {{name}} → {var.name}, other braces escaped. */
const template = (t) =>
  String(t ?? "")
    .split(OLD_TOKEN)
    .map((part, i) => (i % 2 ? refOf(`var.${part}`) : escapeLit(part)))
    .join("");

function migrateElement(el) {
  const out = { ...el };
  if (out.type === "text") out.text = template(out.text);
  for (const [prop, name] of Object.entries(el.bind ?? {})) if (prop !== "text") out[prop] = refOf(`var.${name}`);
  delete out.bind;
  return out;
}

function migratePreset(p) {
  return {
    ...p,
    elements: p.elements.map(migrateElement),
    variables: p.variables.map((v) => {
      const path = sourcePath(v.source, null);
      const kind = v.kind === "sample-image" ? "image" : v.kind;
      // A source every listing has becomes the default; a sample answer stays on the instances.
      const def = path && allowed(path, "default") ? refOf(path) : v.default ?? (kind === "visible" ? true : kind === "image" ? null : kind === "text" ? "" : v.default ?? null);
      return { name: v.name, label: v.label, kind, default: kind === "text" && typeof def === "string" && !path ? escapeLit(def) : def };
    }),
  };
}

/** An old instance value: text tokens like "{{pet name}}" (typed by hand) become the answer they meant. */
function migrateValue(value, v, listing, ctx) {
  if (typeof value !== "string") return value;
  if (v.kind === "image" || v.kind === "sample-image") {
    const sample = sampleOf(ctx);
    const photoQ = listing?.questions?.find((q) => q.type === "photo");
    if (sample && photoQ && value === sample.photo) return refOf(`listing.sample.answer.${photoQ.fills}`);
    if (sample && value === sample.proofs[ctx.image?.sample?.proof]) return refOf("listing.sample.proof");
    return value;
  }
  if (v.kind !== "text") return value;
  return value.replace(/\{\{\s*([^{}]+?)\s*\}\}|(\{)/g, (m, label, brace) => {
    if (brace) return "{{";
    const q = listing?.questions?.find((x) => x.label.toLowerCase() === label.toLowerCase() || x.fills === label);
    return q ? refOf(`listing.sample.answer.${q.fills}`) : escapeLit(m);
  });
}

// ---- version 2 → 3: sample answers move under `answer.` -------------------------------------------

const BUILT_IN = new Set(["label", "proof", "first_image"]);

/** listing.sample.<fills> → listing.sample.answer.<fills>; listing.samples.<id>.<fills> likewise. */
function answerPath(path) {
  const seg = path.split(".");
  if (seg[0] !== "listing") return path;
  if (seg[1] === "sample" && seg.length === 3 && !BUILT_IN.has(seg[2])) return ["listing", "sample", "answer", seg[2]].join(".");
  if (seg[1] === "samples" && seg.length === 4 && !BUILT_IN.has(seg[3])) return ["listing", "samples", seg[2], "answer", seg[3]].join(".");
  return path;
}

/** Every string in a saved document, with its references rewritten. */
function rewriteRefs(value) {
  if (typeof value === "string") {
    if (!value.includes("listing.sample")) return value;
    return serialize(parse(value).map((p) => (p.ref ? { ref: answerPath(p.ref) } : p)));
  }
  if (Array.isArray(value)) return value.map(rewriteRefs);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewriteRefs(v)]));
  return value;
}

function v2to3(doc) {
  const out = rewriteRefs(doc);
  // The Polaroid's photo now follows the listing's first photo question, so it needs no setup.
  const polaroid = out.presets.find((p) => p.id === "polaroid");
  const photo = polaroid?.variables.find((v) => v.name === "photo");
  if (photo?.default === "{listing.sample.proof}") photo.default = "{listing.sample.first_image}";
  return { ...out, version: 3 };
}

// ---- version 3 → 4: a Font kind ------------------------------------------------------------------

/** Text variables that only ever fill a font become Font variables (the panel shows the font picker). */
function v3to4(doc) {
  const presets = doc.presets.map((p) => ({
    ...p,
    variables: p.variables.map((v) => {
      if (v.kind !== "text") return v;
      const ref = `{var.${v.name}}`;
      const asFont = p.elements.some((el) => el.fontFamily === ref);
      const elsewhere = p.elements.some((el) => Object.entries(el).some(([k, x]) => k !== "fontFamily" && typeof x === "string" && x.includes(ref)));
      return asFont && !elsewhere ? { ...v, kind: "font", default: typeof v.default === "string" ? v.default.replaceAll("{{", "{") : v.default } : v;
    }),
  }));
  return { ...doc, presets, version: 4 };
}

/** doc = { presets, images, fields? }; listings = the fixture. Returns a new doc at VERSION. */
export function migrateDoc(doc, listings) {
  if (doc?.version === VERSION) return doc;
  if (doc?.version === 3) return v3to4(doc);
  if (doc?.version === 2) return v3to4(v2to3(doc));
  return v3to4(migrateV1(doc, listings));
}

function migrateV1(doc, listings) {
  const listingOf = (key) => listings.find((l) => l.images.some((i) => i.key === key));
  const oldById = new Map(doc.presets.map((p) => [p.id, p]));
  const seedIds = new Set(SEED_PRESETS.map((p) => p.id));
  // The demo presets are replaced by their new versions (same look, more variables); presets made
  // in the editor are converted.
  const presets = doc.presets.map((p) => (seedIds.has(p.id) ? structuredClone(SEED_PRESETS.find((s) => s.id === p.id)) : migratePreset(p)));
  for (const s of SEED_PRESETS) if (!oldById.has(s.id)) presets.push(structuredClone(s));
  const images = {};
  for (const [key, img] of Object.entries(doc.images ?? {})) {
    const listing = listingOf(key);
    const ctx = { listing, image: listing?.images.find((i) => i.key === key) };
    images[key] = {
      elements: img.elements.map((node) => {
        if (node.type !== "instance") return migrateElement(node);
        const old = oldById.get(node.preset);
        if (!old) return node;
        const values = {};
        for (const v of old.variables) {
          if (Object.hasOwn(node.values ?? {}, v.name)) values[v.name] = migrateValue(node.values[v.name], v, listing, ctx);
          else {
            // It used to follow a sample answer or photo: keep that, as this image's expression.
            const path = sourcePath(v.source, listing);
            if (path && !allowed(path, "default")) values[v.name] = refOf(path);
          }
        }
        return { ...node, values };
      }),
    };
  }
  for (const [key, img] of Object.entries(SEED_IMAGES)) if (!images[key]?.elements?.length) images[key] = structuredClone(img);
  const fields = { ...structuredClone(SEED_FIELDS), ...(doc.fields ?? {}) };
  return { version: 3, presets, images, fields };
}

export const seedDoc = () => ({ version: VERSION, presets: structuredClone(SEED_PRESETS), images: structuredClone(SEED_IMAGES), fields: structuredClone(SEED_FIELDS) });
