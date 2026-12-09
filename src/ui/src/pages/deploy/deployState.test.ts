import { describe, expect, it } from "vitest";
import { stage as stagePlan } from "../../test/plans";
import { listingDelta, phaseDelta, plannedDelta, viewOf } from "../../test/runViews";
import type { PlanDTO, StagePlanDTO } from "../../types";
import { applyStarted, controlPhase, deployState, initialRunView, mergeDelta } from "./deployState";

/**
 * The server folds a run's events into its view (`run_view.py`, tested there); this side
 * merges the streamed deltas and reads the view as the deploy page's state.
 */

const LISTING = "mushroom-club-tee";

function plan(stagePlans: StagePlanDTO[], overrides: Partial<PlanDTO> = {}): PlanDTO {
  return {
    listing: LISTING,
    is_live: false,
    etsy_listing_id: 1698234512,
    publishable: false,
    stage_plans: stagePlans,
    ...overrides,
  };
}

const RENDER_RUN = stagePlan({ stage: "render", will_run: true, reason: "scenes changed" });
const RENDER_SKIP = stagePlan({ stage: "render", will_run: false });
const PUBLISH_BLOCKED = stagePlan({
  stage: "publish",
  will_run: false,
  blocked: "XXXL at 159 NOK is below Printify's cost of $17.20.",
});

describe("mergeDelta", () => {
  it("replaces the run fields a delta names and patches only the listing fields it names", () => {
    const planned = viewOf([phaseDelta("planning"), plannedDelta(plan([RENDER_RUN]), "fp-1")]);
    const merged = mergeDelta(planned, {
      id: 3,
      run: { phase: "ready", version: 3 },
      listings: { [LISTING]: { checking_stage: "render" } },
    });

    expect(merged.version).toBe(3);
    expect(merged.phase).toBe("ready");
    expect(merged.listings[LISTING]?.plan).toEqual(plan([RENDER_RUN]));
    expect(merged.listings[LISTING]?.fingerprint).toBe("fp-1");
    expect(merged.listings[LISTING]?.checking_stage).toBe("render");
    expect(planned.phase).toBe("planning");
  });

  it("gives a listing it has not seen every field", () => {
    const merged = mergeDelta(initialRunView, {
      id: 1,
      run: {},
      listings: { other: { failure_message: "invalid" } },
    });

    expect(merged.listings.other).toMatchObject({ plan: null, stale: false, stage_runtime: {} });
    expect(merged.listings.other?.failure_message).toBe("invalid");
  });
});

describe("deployState", () => {
  it("reads a listing's view as the page's state, with times in epoch milliseconds", () => {
    const view = viewOf([
      phaseDelta("applying"),
      plannedDelta(plan([RENDER_RUN]), "fp-1"),
      listingDelta(LISTING, {
        previews_rendered: ["lifestyle-02|moss"],
        stage_runtime: {
          render: {
            kind: "applied",
            started_at: "2026-09-17T10:00:00Z",
            finished_at: "2026-09-17T10:00:12.500Z",
          },
          publish: { kind: "applying", log: "uploading", started_at: "not a time" },
          etsy_listing: {
            kind: "failed",
            message: "Etsy said no",
            started_at: "2026-09-17T10:00:13Z",
            finished_at: "2026-09-17T10:00:14Z",
          },
        },
      }),
    ]);

    const state = deployState(view, LISTING);

    expect(state.phase).toBe("applying");
    expect(state.plan).toEqual(plan([RENDER_RUN]));
    expect(state.fingerprint).toBe("fp-1");
    expect(state.previewsRendered).toEqual(new Set(["lifestyle-02|moss"]));
    expect(state.stageRuntime).toEqual({
      render: {
        kind: "applied",
        startedAt: Date.parse("2026-09-17T10:00:00Z"),
        finishedAt: Date.parse("2026-09-17T10:00:12.500Z"),
      },
      publish: { kind: "applying", log: "uploading", startedAt: 0 },
      etsy_listing: {
        kind: "failed",
        message: "Etsy said no",
        startedAt: Date.parse("2026-09-17T10:00:13Z"),
        finishedAt: Date.parse("2026-09-17T10:00:14Z"),
      },
    });
  });

  it("starts queued with nothing known yet", () => {
    const state = deployState(initialRunView, LISTING);

    expect(state.phase).toBe("queued");
    expect(state.plan).toBeNull();
    expect(state.stageRuntime).toEqual({});
    expect(state.previewsRendered.size).toBe(0);
  });
});

describe("applyStarted", () => {
  it("keeps the reviewed plan on screen and forgets the rest of the plan run", () => {
    const reviewed = viewOf([
      plannedDelta(plan([RENDER_RUN]), "fp-1"),
      listingDelta(LISTING, { previews_rendered: ["lifestyle-02|moss"] }),
      phaseDelta("ready"),
    ]);

    const state = deployState(applyStarted(reviewed, LISTING), LISTING);

    expect(state.phase).toBe("queued");
    expect(state.plan).toEqual(plan([RENDER_RUN]));
    expect(state.fingerprint).toBe("fp-1");
    expect(state.previewsRendered.size).toBe(0);
    expect(applyStarted(initialRunView, LISTING)).toEqual(initialRunView);
  });
});

describe("controlPhase", () => {
  function ready(stages: StagePlanDTO[], overrides: Partial<PlanDTO> = {}) {
    return deployState(
      viewOf([plannedDelta(plan(stages, overrides)), phaseDelta("ready")]),
      LISTING,
    );
  }

  it("reads the planned hinge before previews or ready as still planning", () => {
    expect(controlPhase(deployState(viewOf([phaseDelta("planned")]), LISTING))).toBe("planning");
  });

  it("reads a ready plan as work, blocked or clean", () => {
    expect(controlPhase(ready([RENDER_RUN, PUBLISH_BLOCKED]))).toBe("ready-work");
    expect(controlPhase(ready([RENDER_SKIP, PUBLISH_BLOCKED]))).toBe("ready-blocked");
    expect(controlPhase(ready([RENDER_SKIP]))).toBe("ready-clean");
  });

  it("counts publishing a draft as work only when the seller asked to publish", () => {
    const publishable = ready([RENDER_SKIP], { publishable: true });

    expect(controlPhase(publishable)).toBe("ready-clean");
    expect(controlPhase(publishable, true)).toBe("ready-work");
  });
});
