import { fileUrl } from "./files";
import {
  $api,
  ApiError,
  apiQuery,
  client,
  dataOf,
  formBody,
  type ReadHow,
  readHow,
} from "./client";
import type { components } from "./schema";

export type StagingDetail = components["schemas"]["StagingDetail"];
export type StagingRow = components["schemas"]["RowReview"];
export type StagingPatch = components["schemas"]["StagingPatch"];
export type BatchDetail = components["schemas"]["BatchDetail"];
export type BatchRow = components["schemas"]["BatchRowDetail"];
export type AiReadinessBlock = components["schemas"]["AiReadinessBlock"];
export type BatchIndexEntry = components["schemas"]["BatchIndexEntry"];
export type BatchStatus = BatchIndexEntry["status"];
export type ListingBatch = components["schemas"]["ListingBatch"];
export type BatchReview = components["schemas"]["BatchReview"];
export type ReviewListing = components["schemas"]["ReviewListing"];
export type ReviewImage = components["schemas"]["ReviewImage"];
export type ReviewSetupLine = components["schemas"]["ReviewSetupLine"];
/** The garment, the description or the price of a listing. */
export type SetupPart = ReviewSetupLine["part"];
/** What the seller says to a part that isn't the batch's: put the batch's on the listing, keep the
 * listing's own, or `ask` again, which puts back what the listing had. */
export type SetupChoice = components["schemas"]["SetupRequest"]["choice"];

/** An upload refused before staging answers a 422 `ApiError` whose `remedy` says what to do. */
export function stageDesigns(listingTemplate: string, files: File[]): Promise<StagingDetail> {
  const form = new FormData();
  form.append("listing_template", listingTemplate);
  for (const file of files) form.append("files", file, file.name);
  return dataOf(client.POST("/api/staging", { body: formBody(form) }));
}

/** An upload refused before staging, as the page shows it, with the files that were refused. */
export interface Refused {
  message: string;
  remedy: string;
  fileNames: string[];
}

/** What an upload refused before staging says, or `null` for any other failure. */
export function refusalOf(exc: unknown, files: File[]): Refused | null {
  if (!(exc instanceof ApiError) || exc.remedy === null) return null;
  return { message: exc.message, remedy: exc.remedy, fileNames: files.map((file) => file.name) };
}

/** Refused as `stageDesigns` is. */
export function stageIntoBatch(batchId: string, files: File[]): Promise<StagingDetail> {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  return dataOf(
    client.POST("/api/batches/{batch_id}/staging", {
      params: { path: { batch_id: batchId } },
      body: formBody(form),
    }),
  );
}

export const stagingPath = (id: string) => ({ params: { path: { session_id: id } } });
export const batchPath = (id: string) => ({ params: { path: { batch_id: id } } });
export const rowPath = (id: string, row: string) => ({
  params: { path: { batch_id: id, row } },
});

/** One batch, shared by every page that shows it. */
export const batchQuery = (id: string, how: ReadHow = {}) =>
  apiQuery({
    ...$api.queryOptions("get", "/api/batches/{batch_id}", batchPath(id)),
    queryFn: ({ signal }) =>
      dataOf(client.GET("/api/batches/{batch_id}", { ...batchPath(id), ...readHow(how), signal })),
  });

/** Everything the review shows of a batch, in one answer. */
export const reviewQuery = (id: string) => ({
  ...apiQuery($api.queryOptions("get", "/api/batches/{batch_id}/review", batchPath(id))),
  meta: { refresh: "page" as const },
});

/** Approves a listing of the batch, or takes that back. */
export const approveRow = (id: string, row: string, reviewed: boolean): Promise<BatchDetail> =>
  dataOf(
    client.PUT("/api/batches/{batch_id}/rows/{row}/reviewed", {
      ...rowPath(id, row),
      body: { reviewed },
    }),
  );

/** Marks an image of a listing as wrong, or takes the mark off. */
export const flagImage = (
  id: string,
  row: string,
  image: string,
  flagged: boolean,
): Promise<ReviewListing> =>
  dataOf(
    client.PUT("/api/batches/{batch_id}/rows/{row}/flags", {
      ...rowPath(id, row),
      body: { image, flagged },
    }),
  );

/** Writes a listing's title, lead or tags, those given. */
export const writeWords = (
  id: string,
  row: string,
  words: Partial<Pick<ReviewListing, "title" | "lead" | "tags">>,
): Promise<ReviewListing> =>
  dataOf(
    client.PUT("/api/batches/{batch_id}/rows/{row}/words", { ...rowPath(id, row), body: words }),
  );

/** Settles a part of a listing's setup, or takes that back. */
export const answerSetup = (
  id: string,
  row: string,
  part: SetupPart,
  choice: SetupChoice,
): Promise<ReviewListing> =>
  dataOf(
    client.PUT("/api/batches/{batch_id}/rows/{row}/setup", {
      ...rowPath(id, row),
      body: { part, choice },
    }),
  );

export function patchStaging(id: string, edit: Partial<StagingPatch>): Promise<StagingDetail> {
  return dataOf(
    client.PATCH("/api/staging/{session_id}", {
      ...stagingPath(id),
      body: { names: edit.names ?? {}, remove: edit.remove ?? [], label: edit.label ?? null },
    }),
  );
}

const CONTROLS = {
  cancel: "/api/batches/{batch_id}/cancel",
  resume: "/api/batches/{batch_id}/resume",
  retry: "/api/batches/{batch_id}/retry",
} as const;

export function controlBatch(id: string, action: keyof typeof CONTROLS): Promise<BatchDetail> {
  return dataOf(client.POST(CONTROLS[action], batchPath(id)));
}

export function stagingThumbnailUrl(id: string, row: string): string {
  return fileUrl("staging", id, row, { thumbnail: true });
}

export function batchRowThumbnailUrl(id: string, row: string): string {
  return fileUrl("batches", id, row, { thumbnail: true });
}
