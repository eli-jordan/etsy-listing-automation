import type { CustomListing } from "../../api/customListings";
import { listingDesign, mockupPreviewUrl } from "../../api/mockupPreviews";
import type { Sample, SampleProof } from "../../api/samples";
import type { ListingDetail } from "../../types";

/** The `custom:` block a listing starts designing per order with: the default proofs. */
export const EMPTY_CUSTOM: CustomListing = {
  brief: "",
  style_reference: null,
  messages: {},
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

/** The file name of a sample's photo, the answer to the listing's photo question. */
export function samplePhoto(
  sample: Sample,
  custom: Pick<CustomListing, "questions"> | null | undefined,
): string | undefined {
  const question = custom?.questions.find((q) => q.type === "photo");
  return question ? sample.answers[question.id] : undefined;
}

/** A sample's proof the Variants stage prints. */
export interface ShownProof {
  sample: Sample;
  proof: SampleProof;
}

/** The newest proof across the listing's samples (the first on a tie), which the Variants
 * stage prints; `null` before any sample has a proof. View only: buyers see the listing
 * photos, and each order prints its own design. */
export function newestProof(samples: readonly Sample[]): ShownProof | null {
  let shown: ShownProof | null = null;
  for (const sample of samples) {
    for (const proof of sample.proofs) {
      if (shown === null || proof.made_at > shown.proof.made_at) shown = { sample, proof };
    }
  }
  return shown;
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
