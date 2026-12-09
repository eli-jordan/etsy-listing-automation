import {
  stageBlocked,
  stageWillRun,
  type ListingRunView,
  type PlanDTO,
  type RunDelta,
  type RunPhase,
  type RunView,
} from "../../types";

/** What the deploy pages show of a run: the server's `RunView` (`run_view.py`), with times
 * as epoch milliseconds and previews as sets. */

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
}

export interface DeployState extends ListingRunState {
  phase: RunPhase;
  /** `previewKey`s of the scenes this run has rendered previews of. */
  previewsRendered: Set<string>;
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
};

/** `view` with one streamed delta merged in. */
export function mergeDelta(view: RunView, delta: RunDelta): RunView {
  const listings = { ...view.listings };
  for (const [name, patch] of Object.entries(delta.listings)) {
    listings[name] = { ...EMPTY_LISTING, ...listings[name], ...patch };
  }
  return { ...view, ...delta.run, listings };
}

/** The view a listing apply shows until its stream's first delta: the plan stays on screen. */
export function applyStarted(view: RunView, listing: string): RunView {
  const shown = view.listings[listing];
  if (shown === undefined) return initialRunView;
  const kept = { ...EMPTY_LISTING, plan: shown.plan, fingerprint: shown.fingerprint };
  return { ...initialRunView, apply_started: true, listings: { [listing]: kept } };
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
  };
}

export function previewKey(template: string, colour: string | null): string {
  return `${template}|${colour ?? ""}`;
}

export function deployState(view: RunView, listing: string): DeployState {
  const shown = view.listings[listing];
  return {
    ...listingRunState(shown),
    phase: view.phase,
    previewsRendered: new Set(shown?.previews_rendered),
  };
}

export type ControlPhase =
  | "queued"
  | "planning"
  | "previewing"
  | "ready-work"
  | "ready-blocked"
  | "ready-clean"
  | "applying"
  | "applied"
  | "stale"
  | "failed"
  | "cancelled";

export function controlPhase(state: DeployState, publish = false): ControlPhase {
  if (state.phase === "ready") {
    const stagePlans = state.plan?.stage_plans ?? [];
    if (stagePlans.some(stageWillRun)) return "ready-work";
    if (publish && state.plan?.publishable === true) return "ready-work";
    if (stagePlans.some((stage) => stageBlocked(stage) !== null)) return "ready-blocked";
    return "ready-clean";
  }
  if (state.phase === "planned") return "planning";
  return state.phase;
}
