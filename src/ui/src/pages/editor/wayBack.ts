/**
 * Where a listing's editor was opened from, which its address says after the `?`: `batch` for the
 * batch's page, and for its review `review=<batch>/<row>` with the `image` that was looked at, or
 * `end=1` for the last screen. `review/editorUrls.ts` writes the review's.
 */
const WAY_BACK = ["batch", "review", "image", "end"];

/** What of an address's search every other address of the same listing's editor has to keep. */
export function keptSearch(search: string): string {
  const kept = [...new URLSearchParams(search)].filter(([name]) => WAY_BACK.includes(name));
  return kept[0] ? `?${new URLSearchParams(kept).toString()}` : "";
}

/** On the history entry of an editor page the review itself went to: a step back is the review. */
export const OVER_REVIEW = { from: "review" } as const;

export const isOverReview = (state: unknown) =>
  (state as { from?: string } | null)?.from === OVER_REVIEW.from;

/** The fields where a listing's garment and its description are chosen. After the `#` of a section's
 * address, one is what the section opens at. */
export const FIELD = {
  garment: "variants-garment",
  description: "details-description-source",
} as const;

/** The place in a batch's review that opened the editor. */
export interface ReviewPlace {
  batch: string;
  row: string;
  /** The review's address, on that listing or on its last screen. */
  to: string;
}

/** The review's own address, without a place in it. */
export const reviewUrl = (batch: string) => `/batches/${encodeURIComponent(batch)}/review`;

/** `null` when the editor wasn't opened from a review, or the address doesn't say which. */
export function reviewPlace(search: string): ReviewPlace | null {
  const params = new URLSearchParams(search);
  const [batch, row] = (params.get("review") ?? "").split("/");
  if (!batch || !row) return null;
  const image = params.get("image");
  const looked = image ? `?image=${encodeURIComponent(image)}` : "";
  const at = params.has("end") ? "end" : encodeURIComponent(row) + looked;
  return { batch, row, to: `${reviewUrl(batch)}/${at}` };
}
