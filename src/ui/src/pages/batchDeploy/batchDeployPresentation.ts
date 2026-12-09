import type { ListingSummary } from "../../types";

export interface CandidateNames {
  add: string[];
  edit: string[];
  remove: string[];
}

export function candidateNames(summaries: readonly ListingSummary[]): CandidateNames {
  const names: CandidateNames = { add: [], edit: [], remove: [] };
  for (const summary of summaries) {
    const hasEtsyListing =
      summary.etsy_listing_id !== null && summary.etsy_listing_id !== undefined;
    if (summary.status === "pending-delete") {
      names.remove.push(summary.name);
    } else if (summary.status === "draft" && !hasEtsyListing) {
      names.add.push(summary.name);
    } else if (
      summary.status === "dirty" ||
      (summary.status === "draft" && hasEtsyListing) ||
      summary.status === "pending-retire"
    ) {
      names.edit.push(summary.name);
    }
  }
  return names;
}
