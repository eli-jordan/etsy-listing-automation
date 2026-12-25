import { batchRowThumbnailUrl, type BatchDetail, type BatchRow } from "../../api/batches";
import { listingDesignThumbnailUrl } from "../../api/listings";
import { reviewUrl } from "../editor/wayBack";

/** A row whose listing exists and opens in the editor. */
export const isOpen = (row: BatchRow) => row.creation === "created" && !row.deleted;

export const rowThumbnail = (batch: string, row: BatchRow) =>
  row.creation === "created"
    ? listingDesignThumbnailUrl(row.design, row.design_version)
    : batchRowThumbnailUrl(batch, row.id);

export const editorUrl = (batch: string, row: Pick<BatchRow, "name">) =>
  `/listings/${encodeURIComponent(row.name)}?batch=${encodeURIComponent(batch)}`;

/** It isn't approved yet, and can be. */
export const waitsForReview = (row: BatchRow) => row.reviewable && !row.reviewed;

/** The review at a flagged listing, with the flagged image on screen. */
export const flaggedUrl = (batch: string, row: Pick<BatchRow, "id">) =>
  `${reviewUrl(batch)}/${row.id}?flagged=1`;

/** A batch row's state, as its progress counts it. */
export type Kind =
  "drafted" | "drafting" | "queued" | "retry" | "stopped" | "deployed" | "deleted" | "none";

/** A row a deploy cancelled offers its own Retry, though Resume skips it (ADR-0050). */
export const isRetryable = (kind: Kind | undefined) => kind === "retry" || kind === "deployed";

export function kindOf(row: BatchRow): Kind {
  if (row.deleted) return "deleted";
  if (row.creation === "failed") return "retry";
  if (row.creation !== "created") return "none";
  switch (row.ai) {
    case "done":
      return "drafted";
    case "running":
      return "drafting";
    case "queued":
      return "queued";
    case "failed":
      return "retry";
    case "stopped":
    case "cancelled":
      return "stopped";
    case "cancelled_by_deploy":
      return "deployed";
    default:
      return "none";
  }
}

export function drafting(batch: BatchDetail | undefined): boolean {
  return (batch?.rows ?? []).some((row) => ["drafting", "queued"].includes(kindOf(row)));
}

export const counter = (kinds: Kind[]) => (kind: Kind) => kinds.filter((k) => k === kind).length;
