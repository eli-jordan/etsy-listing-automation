import type { BatchIndexEntry, BatchStatus } from "../../api/batches";
import { clock, dayMonth } from "../../dates";

/** In the order the Status filter offers them. */
export const STATUS_LABELS: Record<BatchStatus, string> = {
  staging: "Staging",
  drafting: "Drafting",
  stopped: "Stopped",
  in_review: "In review",
  complete: "Complete",
};

/** Today with the time, Yesterday, or the day and month. */
export function created(iso: string): string {
  const when = new Date(iso);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (when.toDateString() === new Date().toDateString()) return `Today ${clock(when)}`;
  if (when.toDateString() === yesterday.toDateString()) return "Yesterday";
  return dayMonth(when);
}

/** A staging session reopens its review; a batch opens its summary. */
export function destination(entry: BatchIndexEntry): string {
  const id = encodeURIComponent(entry.id);
  return entry.kind === "staging" ? `/batches/staging/${id}` : `/batches/${id}`;
}

/** Add designs reopens a batch's unfinished add, or starts an upload bound to the batch. */
/** The new batch flow with `template` chosen. */
export function newBatchPath(template: string): string {
  return `/batches/new?template=${encodeURIComponent(template)}`;
}

export function addDesignsPath(batchId: string, pendingAdd: string | null | undefined): string {
  return pendingAdd
    ? `/batches/staging/${encodeURIComponent(pendingAdd)}`
    : `/batches/${encodeURIComponent(batchId)}/add`;
}
