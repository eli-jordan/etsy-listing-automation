import { initialOverview, initialRunView, mergeDelta } from "../pages/deploy/deployState";
import type { BatchListingState } from "../pages/batchDeploy/batchDeployState";
import type { ListingRunView, PlanDTO, RunDelta, RunOverview, RunPhase, RunView } from "../types";

/** A run's delta before it has its place in the run's sequence. */
export type RunDeltaDraft = Omit<RunDelta, "id">;

/** `drafts` with the ids a run gives its deltas: `first`, `first + 1`, … in order. */
export function numbered(drafts: RunDeltaDraft[], first = 1): RunDelta[] {
  return drafts.map((draft, index) => ({ ...draft, id: first + index }));
}

/** The view `drafts` leave, merged over `from` the way the page merges its stream. */
export function viewOf(drafts: RunDeltaDraft[], from: RunView = initialRunView): RunView {
  return numbered(drafts, from.version + 1).reduce(
    (view, delta) => ({ ...mergeDelta(view, delta), version: delta.id }),
    from,
  );
}

export function phaseDelta(phase: RunPhase): RunDeltaDraft {
  return { run: { phase }, listings: {} };
}

/** The server's overview of the run, `facts` over a queued run's. */
export function overviewDelta(facts: Partial<RunOverview>): RunDeltaDraft {
  return { run: { overview: { ...initialOverview, ...facts } }, listings: {} };
}

export function listingDelta(
  listing: string,
  patch: Partial<ListingRunView>,
  run: RunDelta["run"] = {},
): RunDeltaDraft {
  return { run, listings: { [listing]: patch } };
}

/** `plan` planned for its own listing, fingerprinted `fp-<listing>` unless `fingerprint` says. */
export function plannedDelta(plan: PlanDTO, fingerprint = `fp-${plan.listing}`): RunDeltaDraft {
  return listingDelta(plan.listing, { plan, fingerprint });
}

/** `listing`'s state on the review page, planned and reviewed as `plan`; the server's group
 * and status say it changes on Etsy in one stage unless `overrides` say otherwise. */
export function batchListing(
  listing: string,
  plan: PlanDTO | null,
  overrides: Partial<BatchListingState> = {},
): BatchListingState {
  return {
    listing,
    reviewedPlan: plan,
    plan,
    fingerprint: plan === null ? null : "fingerprint",
    planFailure: null,
    failureMessage: null,
    stale: false,
    checkingStage: null,
    stageRuntime: {},
    group: "change",
    status: "1 stage",
    previewsWaiting: new Set(),
    ...overrides,
  };
}
