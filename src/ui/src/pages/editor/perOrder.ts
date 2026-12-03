import type { CustomListing } from "../../api/customListings";
import { listingDesign, mockupPreviewUrl } from "../../api/mockupPreviews";
import type { Sample, SampleProof } from "../../api/samples";
import type { ListingDetail } from "../../types";

/** The `custom:` block a listing starts designing per order with: the default proofs. */
export const EMPTY_CUSTOM: CustomListing = {
  brief: "",
  style_reference: null,
  questions: [],
  proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
  proof_mockup: null,
};

export interface SetupCounts {
  questions: number;
  /** `null` until the listing's samples have loaded. */
  samples: number | null;
}

export function questionCount(count: number): string {
  if (count === 0) return "No buyer questions";
  return `${count} buyer ${count === 1 ? "question" : "questions"}`;
}

export function sampleCount(count: number): string {
  if (count === 0) return "No samples yet";
  return `${count} ${count === 1 ? "sample" : "samples"}`;
}

/** What turning designed per order off keeps with the listing, for its dialog: "the style",
 * "the 2 buyer questions", "the 3 samples". Empty when nothing was set up. */
export function keptSetup(custom: ListingDetail["custom"], samples: number): string[] {
  return [
    ...(custom?.style_reference || custom?.brief ? ["the style"] : []),
    ...(custom?.questions.length ? [`the ${questionCount(custom.questions.length)}`] : []),
    ...(samples > 0 ? [`the ${sampleCount(samples)}`] : []),
  ];
}

/** Which sample, and which model's proof of it, the Variants stage prints. View state only:
 * buyers see the listing photos, and each order prints its own design. */
export interface SamplePick {
  sample: string | null;
  model: string | null;
}

export const NO_PICK: SamplePick = { sample: null, model: null };

export interface PickedProof {
  sample: Sample;
  proof: SampleProof | null;
}

/** The picked sample, else the first; its proof by the picked model, else its first. */
export function pickedProof(samples: readonly Sample[], pick: SamplePick): PickedProof | null {
  const sample = samples.find((s) => s.id === pick.sample) ?? samples[0];
  if (sample === undefined) return null;
  const proof = sample.proofs.find((p) => p.model === pick.model) ?? sample.proofs[0] ?? null;
  return { sample, proof };
}

export const proofFile = (proof: SampleProof) => `proofs/${proof.id}.png`;

/** `proof` on `template` in `colour`, as the Customisation tab's samples mock it up. */
export function sampleMockupUrl(
  listing: string,
  sample: Sample,
  proof: SampleProof,
  template: string,
  colour: string | null,
): string {
  const design = listingDesign(listing, `samples/${sample.id}/${proofFile(proof)}`);
  const url = mockupPreviewUrl(design, template, colour, null);
  return `${url}&scale=editor&v=${encodeURIComponent(proof.made_at)}`;
}
