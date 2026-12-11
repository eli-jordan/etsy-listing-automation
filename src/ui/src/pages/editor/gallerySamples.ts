import type { components } from "../../api/schema";
import type { Sample } from "../../api/samples";
import { isMockup, mediaLabel } from "../../media";
import type { MediaEntry, TemplateMediaEntry } from "../../types";
import { newestProof } from "./perOrder";

/** Which sample's proof one of a custom listing's mockups prints (`samples/<id>/proofs/<proof>.png`). */
export type SampleChoice = components["schemas"]["SampleChoice"];

/** What a new mockup prints: the newest proof across the samples (the first on a tie), or
 * `null` before any sample has a proof. */
export function defaultSample(samples: readonly Sample[] | null): SampleChoice | null {
  const shown = samples === null ? null : newestProof(samples);
  return shown === null ? null : { id: shown.sample.id, proof: shown.proof.id };
}

/** The gallery images that print one of `sample`'s proofs, by their labels. */
export function imagesUsing(media: readonly MediaEntry[], sample: string): string[] {
  return media
    .filter((m): m is TemplateMediaEntry => isMockup(m) && m.sample?.id === sample)
    .map(mediaLabel);
}

/** What a custom listing's scene URLs change with, besides each one's entry: when each
 * sample's proofs were made, since a new samples run makes them again under the same ids. */
export function samplesVersion(samples: readonly Sample[]): string {
  return samples.map((s) => `${s.id}@${s.proofs.map((p) => p.made_at).join("+")}`).join(",");
}
