// SPIKE, throwaway. The overlay model: plain data, shared by the editor, the browser renderer and
// the Node renderer. Nothing here knows about React or Konva.
//
// An image holds a list of top-level nodes, bottom first. A node is either an element
//   { id, type: "text" | "image" | "shape" | "art", x, y, rotation, scaleX, scaleY, opacity, visible, ...props, bind? }
// (x, y is the element's centre) or a linked preset instance
//   { id, type: "instance", preset, x, y, rotation, scale, values: { variable: value } }.
// A preset is { id, name, category, width, height, elements, variables }. Its elements use the same
// shape as above, in the preset's own frame (0..width, 0..height). `bind` maps an element property to
// a variable; text also takes {{variable}} tokens.

export const SIZE = 2048;

let counter = 0;
export const uid = (prefix = "el") =>
  `${prefix}_${Date.now().toString(36).slice(-4)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const KINDS = {
  text: { label: "Text" },
  number: { label: "Number" },
  colour: { label: "Colour" },
  visible: { label: "Show / hide" },
  image: { label: "Image" },
  "sample-image": { label: "Sample image" },
};

/** The properties a preset author can bind to a variable, per element type. */
export const BINDABLE = {
  text: [
    { key: "text", label: "Text", kind: "text" },
    { key: "fill", label: "Colour", kind: "colour" },
    { key: "fontSize", label: "Size", kind: "number" },
    { key: "visible", label: "Visible", kind: "visible" },
  ],
  image: [
    { key: "src", label: "Picture", kind: "image" },
    { key: "visible", label: "Visible", kind: "visible" },
  ],
  shape: [
    { key: "fill", label: "Fill", kind: "colour" },
    { key: "stroke", label: "Outline", kind: "colour" },
    { key: "visible", label: "Visible", kind: "visible" },
  ],
  art: [
    { key: "src", label: "Sticker", kind: "image" },
    { key: "visible", label: "Visible", kind: "visible" },
  ],
};

/** Listing data a variable's default can come from. */
export function sourceOptions(kind, listing) {
  if (kind === "text") {
    const answers = (listing?.questions ?? [])
      .filter((q) => q.type === "text")
      .map((q) => ({ value: `sample.answer:${q.id}`, label: `Sample's ${q.label}` }));
    return [
      { value: "listing.shortTitle", label: "Listing name" },
      { value: "listing.title", label: "Listing title (full)" },
      { value: "entry.colourName", label: "Shirt colour" },
      { value: "sample.label", label: "Sample name" },
      ...answers,
    ];
  }
  if (kind === "image" || kind === "sample-image") {
    const sample = [
      { value: "sample.photo", label: "Sample's photo" },
      { value: "sample.proof", label: "Sample's design (proof)" },
    ];
    return kind === "sample-image" ? sample : [...sample, { value: "listing.design", label: "Listing design" }];
  }
  return [];
}

export function sourceLabel(source, listing) {
  if (!source) return null;
  const all = [...sourceOptions("text", listing), ...sourceOptions("image", listing)];
  return all.find((o) => o.value === source)?.label ?? (source.startsWith("sample.answer:") ? "Sample's answer" : source);
}

/** ctx = { listing, image } from the fixture. */
export function sampleOf(ctx) {
  const samples = ctx?.listing?.samples ?? [];
  return samples.find((s) => s.id === ctx?.image?.sample?.id) ?? samples[0] ?? null;
}

export function readSource(source, ctx) {
  if (!source || !ctx) return undefined;
  const sample = sampleOf(ctx);
  if (source === "listing.shortTitle") return ctx.listing.shortTitle;
  if (source === "listing.title") return ctx.listing.title;
  if (source === "listing.design") return ctx.listing.design ?? undefined;
  if (source === "entry.colourName") return ctx.image?.colourName;
  if (source === "sample.label") return sample?.label;
  if (source === "sample.photo") return sample?.photo ?? undefined;
  if (source === "sample.proof") {
    if (!sample) return undefined;
    return sample.proofs[ctx.image?.sample?.proof] ?? Object.values(sample.proofs)[0];
  }
  if (source.startsWith("sample.answer:")) return sample?.answers[source.slice("sample.answer:".length)];
  return undefined;
}

export const FEATURED_FONTS = [
  "Gochi Hand", "Caveat", "Permanent Marker", "Pacifico", "Shadows Into Light", "Amatic SC", "Lobster",
  "Bebas Neue", "Anton", "Oswald", "Archivo Black", "Montserrat", "Poppins", "Playfair Display",
  "DM Serif Display", "Abril Fatface", "Righteous", "Bungee", "Fredoka", "Kalam", "Patrick Hand", "Rubik",
];

/** "Add text" styles in the Text tool, like Polotno's font combinations. */
export const TEXT_STYLES = [
  { name: "Bold heading", fontFamily: "Anton", fontSize: 150, fontWeight: 400, text: "BIG NEWS", letterSpacing: 2 },
  { name: "Handwritten", fontFamily: "Caveat", fontSize: 130, fontWeight: 700, text: "Made with love" },
  { name: "Marker", fontFamily: "Permanent Marker", fontSize: 110, fontWeight: 400, text: "Gift idea!" },
  { name: "Elegant serif", fontFamily: "Playfair Display", fontSize: 110, fontWeight: 700, text: "Limited edition" },
  { name: "Script", fontFamily: "Pacifico", fontSize: 110, fontWeight: 400, text: "Happy birthday" },
  { name: "Clean sans", fontFamily: "Montserrat", fontSize: 90, fontWeight: 700, text: "UNISEX FIT", letterSpacing: 6 },
];

export function newText(style, at) {
  return {
    id: uid("text"), type: "text", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    text: style.text ?? "Text", fontFamily: style.fontFamily ?? "Montserrat", fontWeight: style.fontWeight ?? 400,
    fontSize: style.fontSize ?? 100, fill: style.fill ?? "#1f1d1a", align: "center", width: style.width ?? 900,
    lineHeight: 1.15, letterSpacing: style.letterSpacing ?? 0, arc: 0, shadow: 0, outline: 0, outlineColour: "#ffffff",
  };
}

export function newImage(src, at, natural) {
  const longest = 700;
  const ratio = natural ? natural.width / natural.height : 1;
  const width = ratio >= 1 ? longest : longest * ratio;
  const height = ratio >= 1 ? longest / ratio : longest;
  return {
    id: uid("image"), type: "image", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    src, width, height, fit: "cover", focusX: 0.5, focusY: 0.5, cornerRadius: 0, shadow: 0,
  };
}

export function newArt(src, at) {
  return {
    id: uid("art"), type: "art", x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, visible: true,
    src, width: 360, height: 360, shadow: 0,
  };
}

export function newShape(shape, at) {
  return {
    id: uid("shape"), type: "shape", shape, x: at.x, y: at.y, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1,
    visible: true, width: 500, height: shape === "ellipse" ? 500 : 320, fill: "#f4c542", stroke: "#ffffff",
    strokeWidth: 0, cornerRadius: shape === "rect" ? 24 : 0, shadow: 0,
  };
}

export function newInstance(preset, at, scale = 1) {
  return { id: uid("inst"), type: "instance", preset: preset.id, x: at.x, y: at.y, rotation: 0, scale, values: {} };
}
