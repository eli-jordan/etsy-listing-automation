// Sample data for the listing editor's round 2: each sample answers every buyer question
// (keyed by question id) and holds the proofs the design agent made for it, one per model.
import calicoGpt from "../../../assets/custom-orders/design-western-gpt-calico-cat-waffles.webp";
import frenchieGpt from "../../../assets/custom-orders/design-western-gpt-french-bulldog.webp";
import frenchieNb from "../../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp";
import goldenGpt from "../../../assets/custom-orders/design-western-gpt-golden-retriever.webp";
import goldenNb from "../../../assets/custom-orders/design-western-nb-golden-retriever-v2.webp";
import collieNb from "../../../assets/custom-orders/design-western-nb-border-collie.webp";
import petCalico from "../../../assets/custom-orders/pet-calico-cat.jpg";
import petCollie from "../../../assets/custom-orders/pet-border-collie.jpg";
import petFrenchie from "../../../assets/custom-orders/pet-french-bulldog.jpg";
import petGolden from "../../../assets/custom-orders/pet-golden-retriever.jpg";

import calicoGptInline from "../../../assets/custom-orders/design-western-gpt-calico-cat-waffles.webp?inline";
import frenchieGptInline from "../../../assets/custom-orders/design-western-gpt-french-bulldog.webp?inline";
import frenchieNbInline from "../../../assets/custom-orders/design-western-nb-french-bulldog-v2.webp?inline";
import goldenGptInline from "../../../assets/custom-orders/design-western-gpt-golden-retriever.webp?inline";
import goldenNbInline from "../../../assets/custom-orders/design-western-nb-golden-retriever-v2.webp?inline";
import collieNbInline from "../../../assets/custom-orders/design-western-nb-border-collie.webp?inline";
import ivoryInline from "../../../assets/template-cards/folded-ivory.jpg?inline";

/** Design URL → the same image inlined, so a mockup can be drawn as one SVG data URL that
 * the app's Lightbox shows like any other picture (an SVG used as an image can't load
 * external files). Prototype only. */
export const INLINE: Record<string, string> = {
  [calicoGpt]: calicoGptInline,
  [frenchieGpt]: frenchieGptInline,
  [frenchieNb]: frenchieNbInline,
  [goldenGpt]: goldenGptInline,
  [goldenNb]: goldenNbInline,
  [collieNb]: collieNbInline,
};
export const SHIRT_INLINE = { Ivory: ivoryInline };

export type Proof = { model: string; image: string; warning?: string };

export type Sample = {
  id: string;
  label: string;
  /** Question id → answer. A photo answer is the image's URL. */
  answers: Record<string, string>;
  /** Empty until the design agent has run on it. */
  proofs: Proof[];
};

export const INITIAL_SAMPLES: Sample[] = [
  {
    id: "s1",
    label: "Frenchie, no name",
    answers: { q1: petFrenchie, q2: "" },
    proofs: [
      { model: "Nano Banana 2.1", image: frenchieNb },
      { model: "GPT Image 2", image: frenchieGpt },
    ],
  },
  {
    id: "s2",
    label: "Golden, BISCUIT",
    answers: { q1: petGolden, q2: "BISCUIT" },
    proofs: [
      { model: "Nano Banana 2.1", image: goldenNb },
      { model: "GPT Image 2", image: goldenGpt },
    ],
  },
  {
    id: "s3",
    label: "Calico, SIR WAFFLES",
    answers: { q1: petCalico, q2: "SIR WAFFLES" },
    proofs: [
      { model: "Nano Banana 2.1", image: calicoGpt, warning: "Stray letters in the corner after 2 tries" },
      { model: "GPT Image 2", image: calicoGpt },
    ],
  },
];

/** What the fake run produces for a new sample's photo (prototype only). */
export const RUN_RESULT: Record<string, string> = {
  [petCollie]: collieNb,
  [petFrenchie]: frenchieGpt,
  [petGolden]: goldenGpt,
  [petCalico]: calicoGpt,
};

/** The photo a click on the upload zone "uploads" (prototype only). */
export const UPLOAD_PHOTO = petCollie;
