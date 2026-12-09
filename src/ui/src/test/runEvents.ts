import type { PlanDTO, RunEvent, RunPhase } from "../types";

type WithoutId<Event> = Event extends unknown ? Omit<Event, "id"> : never;

/** A run event before it has its place in the run's sequence. */
export type RunEventDraft = WithoutId<RunEvent>;

/** `drafts` with the ids a run gives its events: `first`, `first + 1`, … in order. */
export function numbered(drafts: RunEventDraft[], first = 1): RunEvent[] {
  return drafts.map((draft, index) => ({ ...draft, id: first + index }));
}

export function phaseEvent(phase: RunPhase): RunEventDraft {
  return { type: "phase", phase };
}

/** `plan` planned for its own listing, fingerprinted `fp-<listing>` unless `fingerprint` says. */
export function plannedEvent(plan: PlanDTO, fingerprint = `fp-${plan.listing}`): RunEventDraft {
  return { type: "listing_planned", listing: plan.listing, plan, fingerprint };
}
