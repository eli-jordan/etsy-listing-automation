import type { components } from "../../api/schema";
import { preferredProof, type Sample } from "../../api/samples";
import { isMockup, mediaLabel } from "../../media";
import type { ListingDetail, MediaEntry, TemplateMediaEntry } from "../../types";
import { newestProof } from "./perOrder";

/** Which sample's proof one of a custom listing's mockups prints (`samples/<id>/proofs/<proof>.png`). */
export type SampleChoice = components["schemas"]["SampleChoice"];

/** What a new mockup prints: the newest of the samples' preferred proofs (the first on a tie),
 * or `null` before any sample has a proof. */
export function defaultSample(samples: readonly Sample[] | null): SampleChoice | null {
  const shown = samples === null ? null : newestProof(samples);
  return shown === null ? null : { id: shown.sample.id, proof: shown.proof.id };
}

/** The value a picker option carries, and back. */
export const choiceValue = (choice: SampleChoice) => `${choice.id}/${choice.proof}`;

export function parseChoice(value: string): SampleChoice | null {
  const [id, proof] = value.split("/");
  return id && proof ? { id, proof } : null;
}

/** The choice that prints `sample`: its preferred proof, or `null` before it has one. */
export function preferredChoice(sample: Sample): SampleChoice | null {
  const proof = preferredProof(sample);
  return proof === null ? null : { id: sample.id, proof: proof.id };
}

/** Why a chosen sample can't be printed, for a picker option standing in for it. */
export function missingChoice(choice: SampleChoice, samples: readonly Sample[]): string | null {
  const sample = samples.find((s) => s.id === choice.id);
  if (sample === undefined) return `${choice.id} was removed`;
  if (!sample.proofs.some((p) => p.id === choice.proof)) {
    return `${sample.label}: proof ${choice.proof} is gone`;
  }
  return preferredProof(sample)?.id === choice.proof
    ? null
    : `${sample.label}: proof ${choice.proof} isn't preferred`;
}

/** The gallery images that print one of `sample`'s proofs, by their labels. */
export function imagesUsing(media: readonly MediaEntry[], sample: string): string[] {
  return media
    .filter((m): m is TemplateMediaEntry => isMockup(m) && m.sample?.id === sample)
    .map(mediaLabel);
}

/** The patch that has `entry` print `choice`. */
export function withSample(
  detail: ListingDetail,
  entry: TemplateMediaEntry,
  choice: SampleChoice,
): { media: MediaEntry[] } {
  return { media: detail.media.map((m) => (m === entry ? { ...entry, sample: choice } : m)) };
}
