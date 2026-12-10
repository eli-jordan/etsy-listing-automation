import type { ListingSummary } from "../../types";

export interface CandidateNames {
  add: string[];
  edit: string[];
  remove: string[];
}

/** The listings a deploy of every listing would add, edit or remove, by the server's `deploy`. */
export function candidateNames(summaries: readonly ListingSummary[]): CandidateNames {
  const names: CandidateNames = { add: [], edit: [], remove: [] };
  for (const summary of summaries) {
    if (summary.deploy) names[summary.deploy].push(summary.name);
  }
  return names;
}
