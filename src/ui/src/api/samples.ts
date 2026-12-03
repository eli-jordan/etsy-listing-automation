import { api, detailMessage, formBody } from "./client";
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

export class SamplesApiError extends Error {}

const path = (listing: string) => ({ params: { path: { name: listing } } });

function page(result: { data?: SamplesPage; error?: unknown }, fallback: string): SamplesPage {
  if (!result.data) throw new SamplesApiError(detailMessage(result.error, fallback));
  return result.data;
}

export async function listSamples(listing: string): Promise<SamplesPage> {
  return page(
    await api.GET("/api/listings/{name}/samples", path(listing)),
    "Could not load the samples",
  );
}

export async function saveSample(listing: string, draft: SampleDraft): Promise<SamplesPage> {
  const form = new FormData();
  form.append("label", draft.label);
  form.append("answers", JSON.stringify(draft.answers));
  if (draft.photo) form.append("photo", draft.photo);
  const fallback = "Could not save the sample";
  if (draft.id === null) {
    const body = formBody<{ label: string; answers: string }>(form);
    return page(
      await api.POST("/api/listings/{name}/samples", { ...path(listing), body }),
      fallback,
    );
  }
  return page(
    await api.PUT("/api/listings/{name}/samples/{sample}", {
      params: { path: { name: listing, sample: draft.id } },
      body: formBody(form),
    }),
    fallback,
  );
}

export async function removeSample(listing: string, sample: string): Promise<SamplesPage> {
  return page(
    await api.DELETE("/api/listings/{name}/samples/{sample}", {
      params: { path: { name: listing, sample } },
    }),
    "Could not remove the sample",
  );
}

/** **Generate**: one design run over every sample, spending at most `maxSpend` dollars. */
export async function generateSamples(listing: string, maxSpend: string): Promise<SamplesPage> {
  return page(
    await api.POST("/api/listings/{name}/samples/runs", {
      ...path(listing),
      body: { max_spend: maxSpend },
    }),
    "Could not start the design agent",
  );
}

/** **Agent session** before any run has a thread: opens one in T3 Code. */
export async function openSamplesSession(listing: string): Promise<SamplesPage> {
  return page(
    await api.POST("/api/listings/{name}/samples/sessions", path(listing)),
    "Could not open an agent session",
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
