// Fake data for the gallery overlays board: the custom listing custom-metal-guitar-pet, its
// samples s1-s7 and a gallery where one template + colour appears twice. Photos are the
// committed design/assets stand-ins or drawn SVG placeholders, never workspace files.
import designCalico from "../../assets/custom-orders/design-metal-nb-calico-cat-v2.webp";
import designCalicoGpt from "../../assets/custom-orders/design-metal-gpt-calico-cat.webp";
import designBlackCat from "../../assets/custom-orders/design-metal-nb-black-cat-cropped-v2.webp";
import designCollie from "../../assets/custom-orders/design-metal-nb-border-collie-v2.webp";
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petBlackCat from "../../assets/custom-orders/pet-black-cat-cropped.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petCollie from "../../assets/custom-orders/pet-border-collie.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import folded from "../../assets/template-labels/folded-with-hat-and-leaf.jpg";
import fence from "../../assets/template-labels/hanging-on-fence.jpg";
import elevator from "../../assets/template-labels/woman-in-elevator.jpg";

export const LISTING = "custom-metal-guitar-pet";
export const STOCK_LISTING = "retro-sunset-cat-tee";

/** A drawn stand-in photo: a flat colour with a soft shape and a label. */
function placeholder(bg: string, fg: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/><circle cx="200" cy="170" r="92" fill="${fg}" opacity=".55"/><rect x="88" y="262" width="224" height="96" rx="48" fill="${fg}" opacity=".4"/><text x="200" y="384" font-family="sans-serif" font-size="22" text-anchor="middle" fill="${fg}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function sheet(bg: string, ink: string, title: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="${bg}"/><text x="200" y="70" font-family="sans-serif" font-size="26" font-weight="700" text-anchor="middle" fill="${ink}">${title}</text>${[0, 1, 2, 3, 4]
    .map((i) => `<rect x="60" y="${110 + i * 50}" width="280" height="30" rx="4" fill="${ink}" opacity="${0.12 + (i % 2) * 0.08}"/>`)
    .join("")}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export type Template = { name: string; photo: string; box: [number, number, number] };

export const TEMPLATES: Record<string, Template> = {
  "cc1717-folded-with-hat-and-leaf": { name: "cc1717-folded-with-hat-and-leaf", photo: folded, box: [0.28, 0.22, 0.43] },
  "cc1717-hanging-on-fence": { name: "cc1717-hanging-on-fence", photo: fence, box: [0.34, 0.17, 0.31] },
  "cc1717-woman-in-elevator": { name: "cc1717-woman-in-elevator", photo: elevator, box: [0.32, 0.24, 0.31] },
  "cc1717-man-sitting-in-white-kitchen": {
    name: "cc1717-man-sitting-in-white-kitchen",
    photo: placeholder("#e9e4da", "#8f8577", "kitchen template"),
    box: [0.34, 0.3, 0.3],
  },
};

export const COLOURS = ["bay", "butter", "island-reef", "ivory", "mustard"];

export type Proof = { id: string; model: string; url: string };
export type Sample = { id: string; label: string; photo: string | null; proofs: Proof[] };

export const SAMPLES: Sample[] = [
  { id: "s1", label: "Luna (Calico cat)", photo: petCalico, proofs: [{ id: "v1", model: "Nano Banana 2.1", url: designCalico }, { id: "v2", model: "GPT Image 2", url: designCalicoGpt }] },
  { id: "s2", label: "Shadow (Black cat)", photo: petBlackCat, proofs: [{ id: "v1", model: "Nano Banana 2.1", url: designBlackCat }] },
  { id: "s3", label: "Tank (French bulldog)", photo: petFrenchie, proofs: [] },
  { id: "s4", label: "Bear (Border collie)", photo: petCollie, proofs: [{ id: "v2", model: "Nano Banana 2.1", url: designCollie }] },
  { id: "s5", label: "Maple (Golden retriever)", photo: petGolden, proofs: [] },
  { id: "s6", label: "Pickle (Dachshund)", photo: placeholder("#d9c3a5", "#6e4f2f", "Pickle"), proofs: [] },
  { id: "s7", label: "Ziggy (Tabby cat)", photo: placeholder("#cfd5c4", "#4f5a43", "Ziggy"), proofs: [] },
];

export const sample = (id: string) => SAMPLES.find((s) => s.id === id);

/** What an overlay's image names. */
export type ImageRef =
  | { kind: "sample-photo"; sample: string }
  | { kind: "sample-proof"; sample: string; proof: string }
  | { kind: "file"; ref: string };

export type Corner = "bottom-right" | "top-right" | "bottom-left" | "top-left";
export type Fit = "fill" | "whole";

export type Polaroid = { type: "polaroid"; image: ImageRef | null; caption: string; corner: Corner; fit: Fit };

export type Entry =
  | { kind: "mockup"; template: string; colour: string; sample: { id: string; proof: string }; overlays: Polaroid[] }
  | { kind: "file"; ref: string };

export type LibraryFile = { ref: string; name: string; url: string };

export const LIBRARY: LibraryFile[] = [
  { ref: "common-media/cc1717-size-guide-male-and-female.png", name: "cc1717-size-guide-male-and-female.png", url: sheet("#f4efe6", "#3d3328", "Size guide") },
  { ref: "common-media/care-instructions.png", name: "care-instructions.png", url: sheet("#eef0ea", "#3c4636", "Care") },
  { ref: "common-media/paw-print-stamp.png", name: "paw-print-stamp.png", url: placeholder("#f3e7d3", "#8a5a2b", "paw print") },
  { ref: "common-media/gift-wrapped-shirt.jpg", name: "gift-wrapped-shirt.jpg", url: placeholder("#e8d6d0", "#7d3f33", "gift wrap") },
  { ref: "common-media/your-photo-here.png", name: "your-photo-here.png", url: placeholder("#eceae4", "#6d6a62", "your photo") },
];

export const OWN_FILES: LibraryFile[] = [
  { ref: "./gallery/folded-mustard-with-photo.png", name: "folded-mustard-with-photo.png", url: placeholder("#e6c86b", "#5b4a17", "hand-made") },
  { ref: "./gallery/fence-butter-with-photo.png", name: "fence-butter-with-photo.png", url: placeholder("#efe1a6", "#5d5326", "hand-made") },
  { ref: "./gallery/elevator-reef-with-photo.png", name: "elevator-reef-with-photo.png", url: placeholder("#9fd1c7", "#24524a", "hand-made") },
];

export const STOCK_LIBRARY: LibraryFile[] = [
  { ref: "./sunset-cat-closeup.jpg", name: "sunset-cat-closeup.jpg", url: placeholder("#f2b880", "#7a3c16", "close-up") },
];

export function fileUrl(ref: string): string {
  return [...LIBRARY, ...OWN_FILES, ...STOCK_LIBRARY].find((f) => f.ref === ref)?.url ?? placeholder("#ddd", "#888", "missing");
}

/** The overlay image's picture and how the form names it. */
export function resolveImage(image: ImageRef | null): { url: string | null; label: string; source: string } {
  if (image === null) return { url: null, label: "No image yet", source: "" };
  if (image.kind === "sample-photo") {
    const s = sample(image.sample);
    return s?.photo
      ? { url: s.photo, label: `${s.label}'s photo`, source: "Sample photo · follows the sample" }
      : { url: null, label: `Sample ${image.sample}'s photo`, source: "Removed" };
  }
  if (image.kind === "sample-proof") {
    const s = sample(image.sample);
    const p = s?.proofs.find((x) => x.id === image.proof);
    return p && s
      ? { url: p.url, label: `${s.label} · proof ${image.proof}`, source: "Sample proof" }
      : { url: null, label: `Sample ${image.sample}'s proof`, source: "Removed" };
  }
  return { url: fileUrl(image.ref), label: image.ref.split("/").pop() ?? image.ref, source: image.ref.startsWith("common-media/") ? "Media library · shared" : "Media library · this listing" };
}

export const polaroid = (image: ImageRef | null, corner: Corner, caption = "", fit?: Fit): Polaroid => ({
  type: "polaroid",
  image,
  caption,
  corner,
  fit: fit ?? (image?.kind === "sample-proof" ? "whole" : "fill"),
});

const m = (template: string, colour: string, s: string, proof: string, overlays: Polaroid[] = []): Entry => ({
  kind: "mockup",
  template: `cc1717-${template}`,
  colour,
  sample: { id: s, proof },
  overlays,
});

/** The gallery once the three hand-made images are mockup entries with a Polaroid. */
export const GALLERY: Entry[] = [
  m("folded-with-hat-and-leaf", "mustard", "s4", "v2"),
  m("folded-with-hat-and-leaf", "mustard", "s4", "v2", [polaroid({ kind: "sample-photo", sample: "s4" }, "bottom-right", "your photo")]),
  m("hanging-on-fence", "butter", "s1", "v1"),
  m("hanging-on-fence", "butter", "s1", "v1", [polaroid({ kind: "sample-photo", sample: "s1" }, "bottom-right", "Luna")]),
  m("woman-in-elevator", "island-reef", "s2", "v1", [polaroid({ kind: "sample-photo", sample: "s2" }, "top-left", "")]),
  m("man-sitting-in-white-kitchen", "bay", "s1", "v2"),
  { kind: "file", ref: "common-media/cc1717-size-guide-male-and-female.png" },
];

/** Today's gallery: the polaroid images are hand-made files that go stale. */
export const TODAY: Entry[] = [
  GALLERY[0],
  { kind: "file", ref: "./gallery/folded-mustard-with-photo.png" },
  GALLERY[2],
  { kind: "file", ref: "./gallery/fence-butter-with-photo.png" },
  { kind: "file", ref: "./gallery/elevator-reef-with-photo.png" },
  GALLERY[5],
  GALLERY[6],
];

/** A two-overlay entry: the sample's photo and another sample's proof. */
export const TWO_OVERLAYS: Polaroid[] = [
  polaroid({ kind: "sample-photo", sample: "s4" }, "bottom-right", "your photo"),
  polaroid({ kind: "sample-proof", sample: "s1", proof: "v1" }, "bottom-left", "or your cat"),
];

export const CORNERS: { value: Corner; label: string }[] = [
  { value: "bottom-right", label: "Bottom right" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "top-left", label: "Top left" },
];

export const entryLabel = (e: Entry) =>
  e.kind === "file" ? (e.ref.split("/").pop() ?? e.ref) : `${e.template} · ${e.colour}`;

/** What a chip-added mockup prints: the newest proof across the samples (defaultSample). */
export const NEWEST = { id: "s4", proof: "v2" };

export type Mockup = Extract<Entry, { kind: "mockup" }>;

/** Every proof of every sample, newest first, for pickers that show them all. */
export const ALL_PROOFS = SAMPLES.flatMap((s) => s.proofs.map((p) => ({ sample: s, proof: p }))).sort((a, b) =>
  a.sample.id === NEWEST.id ? -1 : b.sample.id === NEWEST.id ? 1 : 0,
);

/** One-click overlays for the presets sheet: the sample's photo or its proof, already placed. */
export const PRESETS: { id: string; label: string; make: (sample: string, proof: string) => Polaroid }[] = [
  { id: "photo-br", label: "Photo, bottom right", make: (s) => polaroid({ kind: "sample-photo", sample: s }, "bottom-right") },
  { id: "photo-tr", label: "Photo, top right", make: (s) => polaroid({ kind: "sample-photo", sample: s }, "top-right") },
  { id: "proof-bl", label: "Proof card, bottom left", make: (s, p) => polaroid({ kind: "sample-proof", sample: s, proof: p }, "bottom-left") },
];
