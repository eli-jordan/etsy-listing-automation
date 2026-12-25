/** What only the review of a batch asks the server, apart from `batches.ts`, which every page
 * loads. */
import {
  type BatchDetail,
  batchPath,
  type ReviewListing,
  rowPath,
  type SetupChoice,
  type SetupPart,
} from "./batches";
import { $api, apiQuery, client, dataOf } from "./client";

/** The browser sends a press even after the page has gone. Behind slow pictures it can wait seconds
 * for a connection, and a phone drops a page without asking. */
const OUTLIVES_PAGE = { keepalive: true };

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
      ...OUTLIVES_PAGE,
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
      ...OUTLIVES_PAGE,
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
    client.PUT("/api/batches/{batch_id}/rows/{row}/words", {
      ...rowPath(id, row),
      ...OUTLIVES_PAGE,
      body: words,
    }),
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
      ...OUTLIVES_PAGE,
      body: { part, choice },
    }),
  );
