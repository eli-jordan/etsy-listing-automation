import { client, dataOf, formBody } from "./client";
import type { components } from "./schema";

/** A custom listing's samples (interactions, *Samples*): pretend orders kept beside its
 * `listing.yaml`, and the latest `samples` design run over them. */
export type SamplesPage = components["schemas"]["SamplesPage"];
export type Sample = components["schemas"]["Sample"];
export type SampleProof = Sample["proofs"][number];
export type SampleRun = components["schemas"]["SampleRun"];

/** What **Save sample** sends: `id` is `null` for Add sample. `answers` leaves out the photo
 * question, whose answer is `photo`; an edit without one keeps the sample's photo. */
export interface SampleDraft {
  id: string | null;
  label: string;
  answers: Record<string, string>;
  photo: File | null;
}

export const listingPath = (listing: string) => ({ params: { path: { name: listing } } });

export async function saveSample(listing: string, draft: SampleDraft): Promise<SamplesPage> {
  const form = new FormData();
  form.append("label", draft.label);
  form.append("answers", JSON.stringify(draft.answers));
  if (draft.photo) form.append("photo", draft.photo);
  if (draft.id === null) {
    const body = formBody<{ label: string; answers: string }>(form);
    return dataOf(client.POST("/api/listings/{name}/samples", { ...listingPath(listing), body }));
  }
  return dataOf(
    client.PUT("/api/listings/{name}/samples/{sample}", {
      params: { path: { name: listing, sample: draft.id } },
      body: formBody(form),
    }),
  );
}

/** Whether a run holds Generate back: the panel shows it working. */
export function isWorking(run: SampleRun | null): boolean {
  return run?.state === "queued" || run?.state === "running";
}

/** A sample's photo or proof, served as one of the listing's own files. `version` changes
 * the address, so a replaced photo or a new run's proof loads again. */
export function sampleFileUrl(
  listing: string,
  sample: string,
  file: string,
  version: string,
  size: "file" | "thumbnail" = "file",
): string {
  const where = `samples/${sample}/${file}`;
  const query = new URLSearchParams({ v: version });
  return `/api/listings/${encodeURIComponent(listing)}/media-files/${where}/${size}?${query.toString()}`;
}
