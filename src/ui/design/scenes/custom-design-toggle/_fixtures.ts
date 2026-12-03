// The pet-portrait custom listing the frames show: its colours, and three samples with
// the proofs the design agent made for each (images from spike 7, as the custom-orders
// scene uses them).
import calicoGpt from "../../assets/custom-orders/design-western-gpt-calico-cat-waffles.webp";
import frenchieGpt from "../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import frenchieNb from "../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import goldenGpt from "../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import goldenNb from "../../assets/custom-orders/design-western-nb-golden-retriever-v2.webp";
import petCalico from "../../assets/custom-orders/pet-calico-cat.jpg";
import petFrenchie from "../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../assets/custom-orders/pet-golden-retriever.jpg";
import styleRef from "../../assets/custom-orders/ref-western-notext.webp";
import type { Issue } from "../../../src/types";

export const LISTING = "western-pet-portrait";
export const PROFILE = "bella-canvas-3001";
export const SIZES = ["S", "M", "L", "XL", "2XL", "3XL"];
export const STYLE_REFERENCE = styleRef;
export const STYLE_REFERENCE_FILE = "western-badge.webp";

export type Colour = { name: string; swatch: string; tone: "light" | "dark"; enabled: boolean };

export const COLOURS: Colour[] = [
  { name: "black", swatch: "#262626", tone: "dark", enabled: true },
  { name: "ivory", swatch: "#efe6d2", tone: "light", enabled: true },
  { name: "moss", swatch: "#5d6746", tone: "dark", enabled: false },
  { name: "natural", swatch: "#e2d3b4", tone: "light", enabled: true },
  { name: "navy", swatch: "#28334d", tone: "dark", enabled: true },
];

export type Proof = { model: string; image: string };
export type Sample = { id: string; label: string; photo: string; name: string; proofs: Proof[] };

export const SAMPLES: Sample[] = [
  {
    id: "s1",
    label: "Frenchie, no name",
    photo: petFrenchie,
    name: "",
    proofs: [
      { model: "Nano Banana 2.1", image: frenchieNb },
      { model: "GPT Image 2", image: frenchieGpt },
    ],
  },
  {
    id: "s2",
    label: "Golden, BISCUIT",
    photo: petGolden,
    name: "BISCUIT",
    proofs: [
      { model: "Nano Banana 2.1", image: goldenNb },
      { model: "GPT Image 2", image: goldenGpt },
    ],
  },
  {
    id: "s3",
    label: "Calico, SIR WAFFLES",
    photo: petCalico,
    name: "SIR WAFFLES",
    proofs: [
      { model: "Nano Banana 2.1", image: calicoGpt },
      { model: "GPT Image 2", image: calicoGpt },
    ],
  },
];

/** What a brand-new listing's banner says before anything is picked (the server's own
 * messages for an empty draft, trimmed to the two that matter here). */
export const NEW_LISTING_ISSUES: Issue[] = [
  { severity: "block", tab: "variants", where: "Garment profile", message: "No garment profile is chosen yet" },
  { severity: "block", tab: "variants", where: "Design", message: "No design is chosen for this listing yet" },
];

/** The same draft once it designs per order: no design to choose, the setup to do. */
export const NEW_CUSTOM_ISSUES: Issue[] = [
  { severity: "block", tab: "variants", where: "Garment profile", message: "No garment profile is chosen yet" },
  {
    severity: "block",
    tab: "customisation",
    where: "Buyer questions",
    message: "Add a photo question, so the buyer can send the photo the design is made from",
  },
];
