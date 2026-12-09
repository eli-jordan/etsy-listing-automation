import { initialRunView, mergeDelta } from "../pages/deploy/deployState";
import type { ListingRunView, PlanDTO, RunDelta, RunPhase, RunView } from "../types";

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
