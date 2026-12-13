import type { components } from "../../api/schema";
import type { Sample } from "../../api/samples";
import { mediaLabel } from "../../media";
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

export function sameChoice(a: SampleChoice | null | undefined, b: SampleChoice | null | undefined) {
  return (a ?? null) === null ? (b ?? null) === null : a?.id === b?.id && a?.proof === b?.proof;
}

/** The value a picker option carries, and back. */
export const choiceValue = (choice: SampleChoice) => `${choice.id}/${choice.proof}`;

export function parseChoice(value: string): SampleChoice | null {
  const [id, proof] = value.split("/");
  return id && proof ? { id, proof } : null;
}

/** What the picker shows for each sample's proofs: "Proof 2 · gpt-image-2". */
export function proofLabel(index: number, model: string): string {
  return `Proof ${index + 1} · ${model}`;
}

/** Why a chosen sample can't be printed, for a picker option standing in for it. */
export function missingChoice(choice: SampleChoice, samples: readonly Sample[]): string | null {
  const sample = samples.find((s) => s.id === choice.id);
  if (sample === undefined) return `${choice.id} was removed`;
  return sample.proofs.some((p) => p.id === choice.proof)
    ? null
    : `${sample.label}: proof ${choice.proof} is gone`;
}

/** The gallery images that print one of `sample`'s proofs, by their labels. */
export function imagesUsing(media: readonly MediaEntry[], sample: string): string[] {
  return media
    .filter((m): m is TemplateMediaEntry => typeof m !== "string" && m.sample?.id === sample)
    .map(mediaLabel);
}
