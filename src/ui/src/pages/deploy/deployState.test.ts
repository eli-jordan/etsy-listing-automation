import { describe, expect, it } from "vitest";
import { stage as stagePlan } from "../../test/plans";
import { listingDelta, phaseDelta, plannedDelta, viewOf } from "../../test/runViews";
import type { PlanDTO, StagePlanDTO } from "../../types";
import { initialRunView, listingRunState, mergeDelta } from "./deployState";

/**
 * The server folds a run's events into its view (`run_view.py`, tested there); this side
 * merges the streamed deltas and reads each listing's view as the review page's state.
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

describe("listingRunState", () => {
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

    const state = listingRunState(view.listings[LISTING]);

    expect(state.plan).toEqual(plan([RENDER_RUN]));
    expect(state.fingerprint).toBe("fp-1");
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

  it("knows nothing of a listing its run has not mentioned yet", () => {
    const state = listingRunState();

    expect(state.plan).toBeNull();
    expect(state.stageRuntime).toEqual({});
  });
});
