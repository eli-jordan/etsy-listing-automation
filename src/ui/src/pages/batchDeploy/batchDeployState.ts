import type { RunPhase, RunView } from "../../types";
import { listingRunState, type ListingRunState } from "../deploy/deployState";

export interface BatchListingState extends ListingRunState {
  listing: string;
}

export interface BatchDeployState {
  phase: RunPhase;
  applyStarted: boolean;
  phaseTimes: Partial<Record<RunPhase, string>>;
  generatedAt: string | null;
  resultAt: string | null;
  /** Not `Object.keys(listings)`: JavaScript sorts integer-like names numerically. */
  reviewedListingOrder: string[];
  listings: Record<string, BatchListingState>;
  previewsRendered: Set<string>;
  currentListing: string | null;
  currentStage: string | null;
}

export function batchPreviewKey(listing: string, template: string, colour: string | null): string {
  return `${listing}|${template}|${colour ?? ""}`;
}

export function batchDeployState(view: RunView): BatchDeployState {
  const entries = Object.entries(view.listings);
  return {
    phase: view.phase,
    applyStarted: view.apply_started,
    phaseTimes: view.phase_times as Partial<Record<RunPhase, string>>,
    generatedAt: view.generated_at,
    resultAt: view.result_at,
    reviewedListingOrder: [...view.reviewed_listing_order],
    listings: Object.fromEntries(
      entries.map(([listing, shown]) => [listing, { ...listingRunState(shown), listing }]),
    ),
    previewsRendered: new Set(
      entries.flatMap(([listing, shown]) =>
        shown.previews_rendered.map((key) => `${listing}|${key}`),
      ),
    ),
    currentListing: view.current_listing,
    currentStage: view.current_stage,
  };
}
