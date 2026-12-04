import { api, detailMessage, formBody } from "./client";
import type { components } from "./schema";

/** A custom listing's `custom:` block. The Customisation tab saves it whole through the
 * listing document API (`useAutosave`), as `{ custom }`. */
export type CustomListing = components["schemas"]["CustomListing"];
export type CustomQuestion = components["schemas"]["CustomQuestion"];
export type QuestionType = CustomQuestion["type"];

export interface ProofModel {
  id: string;
  label: string;
  /** Why a seller picks it (interactions, *Proofs per order*). */
  why: string;
  /** US dollars per generation; `null` for a model the app has no price for. */
  cost: number | null;
}

export class CustomListingsApiError extends Error {}

const MODELS: Record<string, { label: string; why: string }> = {
  "nano-banana-2.1": { label: "Nano Banana 2.1", why: "Follows the style reference closely" },
  "gpt-image-2": { label: "GPT Image 2", why: "Keeps the subject's likeness best" },
};

export function modelInfo(id: string): { label: string; why: string } {
  return MODELS[id] ?? { label: id, why: "" };
}

/** Every model a proof may name, in the app's order. */
export async function listProofModels(): Promise<ProofModel[]> {
  const { data, error } = await api.GET("/api/proof-models");
  if (error || !data) throw new CustomListingsApiError("Could not load the proof models");
  return data.map((m) => ({
    id: m.id,
    ...modelInfo(m.id),
    cost: m.cost === null ? null : Number(m.cost),
  }));
}

/** **Replace** or the drop zone: stores the file beside `listing.yaml` and answers the
 * ref for `custom.style_reference`, which the caller saves with the listing. */
export async function uploadStyleReference(listing: string, file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const { data, error } = await api.PUT("/api/listings/{name}/style-reference", {
    params: { path: { name: listing } },
    body: formBody(form),
  });
  if (!data)
    throw new CustomListingsApiError(detailMessage(error, `Could not upload ${file.name}`));
  return data.ref;
}

/** The image `ref` names, the listing's style reference. The server reads `ref` itself, so a
 * fresh upload shows before the listing saves it; `version` makes a replaced file load again. */
export function styleReferenceUrl(listing: string, ref: string, version = 0): string {
  const query = new URLSearchParams({ ref });
  if (version > 0) query.set("v", String(version));
  return `/api/listings/${encodeURIComponent(listing)}/style-reference?${query.toString()}`;
}
