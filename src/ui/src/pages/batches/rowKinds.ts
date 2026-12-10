import type { BatchDetail, BatchRow } from "../../api/batches";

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
