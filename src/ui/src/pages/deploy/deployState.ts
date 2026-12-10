import type { ListingRunView, PlanDTO, RunDelta, RunOverview, RunView } from "../../types";

/** What the review page shows of a run: the server's `RunView` (`run_view.py`), with times
 * as epoch milliseconds and waiting previews as a set. */

export type StageRuntimeStatus =
  | { kind: "applying"; log: string | null; startedAt: number }
  | { kind: "applied"; startedAt: number; finishedAt: number }
  | { kind: "failed"; message: string; startedAt: number; finishedAt: number };

export interface ListingRunState {
  reviewedPlan: PlanDTO | null;
  plan: PlanDTO | null;
  fingerprint: string | null;
  planFailure: string | null;
  failureMessage: string | null;
  stale: boolean;
  checkingStage: string | null;
  stageRuntime: Record<string, StageRuntimeStatus>;
  group: ListingRunView["group"];
  status: string;
  previewsWaiting: ReadonlySet<string>;
}

const EMPTY_LISTING: ListingRunView = {
  reviewed_plan: null,
  plan: null,
  fingerprint: null,
  plan_failure: null,
  failure_message: null,
  stale: false,
  checking_stage: null,
  stage_runtime: {},
  previews_rendered: [],
  group: "attention",
  status: "Needs attention",
  previews_waiting: [],
};

const NO_WORK = { listings: 0, nothing_to_do: false };

/** `run_overview.py`'s `RunOverview()`: a queued run's. */
export const initialOverview: RunOverview = {
  stage: "planning",
  finished: false,
  counts: { add: 0, edit: 0, remove: 0 },
  previews: { required: 0, ready: 0 },
  stages: [],
  result: { succeeded: 0, failed: 0, stale: 0, blocked: 0, partial: false },
  work: NO_WORK,
  work_publishing: NO_WORK,
  going_live: [],
};

export const initialRunView: RunView = {
  version: 0,
  phase: "queued",
  apply_started: false,
  phase_times: {},
  generated_at: null,
  result_at: null,
  reviewed_listing_order: [],
  listings: {},
  current_listing: null,
  current_stage: null,
  overview: initialOverview,
};

/** `view` with one streamed delta merged in. */
export function mergeDelta(view: RunView, delta: RunDelta): RunView {
  const listings = { ...view.listings };
  for (const [name, patch] of Object.entries(delta.listings)) {
    listings[name] = { ...EMPTY_LISTING, ...listings[name], ...patch };
  }
  return { ...view, ...delta.run, listings };
}

function epochMs(at: string): number {
  const parsed = Date.parse(at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function runtime(status: ListingRunView["stage_runtime"][string]): StageRuntimeStatus {
  switch (status.kind) {
    case "applying":
      return { kind: "applying", log: status.log, startedAt: epochMs(status.started_at) };
    case "applied":
      return {
        kind: "applied",
        startedAt: epochMs(status.started_at),
        finishedAt: epochMs(status.finished_at),
      };
    case "failed":
      return {
        kind: "failed",
        message: status.message,
        startedAt: epochMs(status.started_at),
        finishedAt: epochMs(status.finished_at),
      };
  }
}

export function listingRunState(view: ListingRunView = EMPTY_LISTING): ListingRunState {
  return {
    reviewedPlan: view.reviewed_plan,
    plan: view.plan,
    fingerprint: view.fingerprint,
    planFailure: view.plan_failure,
    failureMessage: view.failure_message,
    stale: view.stale,
    checkingStage: view.checking_stage,
    stageRuntime: Object.fromEntries(
      Object.entries(view.stage_runtime).map(([stage, status]) => [stage, runtime(status)]),
    ),
    group: view.group,
    status: view.status,
    previewsWaiting: new Set(view.previews_waiting),
  };
}

export function previewKey(template: string, colour: string | null): string {
  return `${template}|${colour ?? ""}`;
}
