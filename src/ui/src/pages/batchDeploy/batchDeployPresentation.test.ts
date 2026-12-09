import { describe, expect, it } from "vitest";
import type { ListingSummary, PlanDTO, StagePlanDTO } from "../../types";
import { stagePlan as stage } from "../../test/helpers";
import { buildComparison } from "../deploy/comparison";
import { listingDelta, phaseDelta, viewOf, type RunDeltaDraft } from "../../test/runViews";
import { batchDeployState, type BatchListingState } from "./batchDeployState";
import {
  aggregateStageOrder,
  aggregateStageProgress,
  batchResult,
  buyerFacingImpacts,
  candidateCounts,
  candidateNames,
  listingStageProgress,
  planGroup,
  type BatchPlanGroup,
} from "./batchDeployPresentation";

function plan(
  listing: string,
  stagePlans: StagePlanDTO[],
  etsyListingId: number | null = 1,
): PlanDTO {
  return {
    listing,
    is_live: etsyListingId !== null,
    etsy_listing_id: etsyListingId,
    publishable: false,
    stage_plans: stagePlans,
  };
}

function summary(overrides: Partial<ListingSummary> = {}): ListingSummary {
  return {
    name: "listing",
    status: "deployed",
    design: "bundled-grid",
    garment_profile: "tee",
    colour_count: 1,
    kind: "stock",
    issue_counts: { block: 0, warn: 0 },
    gestures: [],
    ...overrides,
  };
}

function listingState(
  name: string,
  listingPlan: PlanDTO,
  stageRuntime: BatchListingState["stageRuntime"] = {},
): BatchListingState {
  return {
    listing: name,
    reviewedPlan: listingPlan,
    plan: listingPlan,
    fingerprint: "fp",
    planFailure: null,
    failureMessage: null,
    stale: false,
    checkingStage: null,
    stageRuntime,
  };
}

describe("candidate listing projections", () => {
  it("classifies add, edit, and remove candidates from local summaries", () => {
    const summaries = [
      summary({ name: "draft", status: "draft", etsy_listing_id: null }),
      summary({ name: "dirty", status: "dirty", etsy_listing_id: 1 }),
      summary({ name: "draft-existing", status: "draft", etsy_listing_id: 2 }),
      summary({ name: "published", status: "live", etsy_listing_id: 3, gestures: ["retire"] }),
      summary({ name: "retire", status: "pending-retire", gestures: ["retire"] }),
      summary({ name: "remove", status: "pending-delete" }),
    ];

    expect(candidateNames(summaries)).toEqual({
      add: ["draft"],
      edit: ["dirty", "draft-existing", "retire"],
      remove: ["remove"],
    });
    expect(candidateCounts([])).toEqual({ add: 0, edit: 0, remove: 0 });
  });
});

describe("plan grouping and buyer-facing impacts", () => {
  it.each<[string, PlanDTO | null, string | null, BatchPlanGroup]>([
    ["remove", plan("x", [stage("retract")]), null, "remove"],
    ["add", plan("x", [stage("render", { will_run: true })], null), null, "add"],
    ["change", plan("x", [stage("publish", { will_run: true })]), null, "change"],
    ["blocked", plan("x", [stage("publish", { blocked: "bad price" })]), null, "attention"],
    ["plan failure", null, "missing", "attention"],
  ])("classifies %s according to the returned plan", (_label, value, failure, expected) => {
    expect(planGroup(value, failure)).toBe(expected);
  });

  it("uses the existing comparison projection for buyer-facing impacts", () => {
    const value = plan("x", [
      stage("etsy_listing", {
        snapshot: {
          live: {
            title: "Old",
            description: "same",
            tags: [],
            materials: [],
            shop_section: null,
            shipping_profile: null,
          },
          desired: {
            title: "New",
            description: "same",
            tags: [],
            materials: [],
            shop_section: null,
            shipping_profile: null,
          },
        },
        changes: [{ kind: "field", path: "title", before: "Old", after: "New" }],
      }),
    ]);

    expect(buyerFacingImpacts(value)).toEqual(buildComparison(value).impacts);
    expect(buyerFacingImpacts(value)).toEqual(["Title"]);
  });
});

describe("stage projections", () => {
  it("unions stage names in engine order and puts retract after normal stages", () => {
    expect(
      aggregateStageOrder([
        plan("a", [stage("render"), stage("publish"), stage("retract")]),
        plan("b", [stage("render"), stage("etsy_media")]),
        plan("c", [stage("retract")]),
      ]),
    ).toEqual(["render", "publish", "etsy_media", "retract"]);
  });

  it("counts only runnable listings in aggregate denominators", () => {
    const alpha = plan("alpha", [stage("render", { will_run: true })]);
    const bravo = plan("bravo", [stage("render", { will_run: true })]);
    const clean = plan("clean", [stage("render")]);
    const states = [
      listingState("alpha", alpha, {
        render: { kind: "applied", startedAt: 1, finishedAt: 2 },
      }),
      listingState("bravo", bravo, {
        render: { kind: "applying", log: "rendering", startedAt: 3 },
      }),
      listingState("clean", clean),
    ];

    expect(aggregateStageProgress([alpha, bravo, clean], states, "render")).toEqual({
      total: 2,
      completed: 1,
      running: 1,
      failed: 0,
    });
    const alphaState = states[0];
    if (alphaState === undefined) throw new Error("missing alpha state");
    expect(listingStageProgress(alpha, alphaState.stageRuntime, "render")).toEqual({
      total: 1,
      completed: 1,
      running: 0,
      failed: 0,
    });
    expect(
      listingStageProgress(
        alpha,
        { render: { kind: "failed", message: "nope", startedAt: 1, finishedAt: 2 } },
        "render",
      ),
    ).toEqual({ total: 1, completed: 0, running: 0, failed: 1 });
    expect(listingStageProgress(clean, {}, "missing")).toEqual({
      total: 0,
      completed: 0,
      running: 0,
      failed: 0,
    });
  });
});

/** `p` planned in a review, as the plan its apply must repeat. */
function reviewed(p: PlanDTO): RunDeltaDraft {
  return listingDelta(p.listing, { plan: p, reviewed_plan: p, fingerprint: p.listing });
}

/** The apply of a review of `order` has started. */
function applying(order: string[]): RunDeltaDraft {
  return {
    run: { phase: "applying", apply_started: true, reviewed_listing_order: order },
    listings: {},
  };
}

describe("batch result projection", () => {
  it("retains successes while classifying mixed failure and stale outcomes", () => {
    const at = "2026-09-21T10:01:00.000Z";
    const result = batchResult(
      batchDeployState(
        viewOf([
          reviewed(plan("success", [stage("render", { will_run: true })])),
          reviewed(plan("failed", [stage("render", { will_run: true })])),
          reviewed(plan("stale", [stage("render", { will_run: true })])),
          applying(["success", "failed", "stale"]),
          listingDelta("success", {
            stage_runtime: { render: { kind: "applied", started_at: at, finished_at: at } },
          }),
          listingDelta("failed", { failure_message: "nope" }),
          listingDelta("stale", {
            failure_message: "changed",
            plan: plan("stale", [stage("render", { will_run: false })]),
            stale: true,
            fingerprint: null,
          }),
          phaseDelta("failed"),
        ]),
      ),
    );

    expect(result).toMatchObject({
      terminal: true,
      succeeded: ["success"],
      failed: ["failed"],
      stale: ["stale"],
      partial: true,
    });
  });

  it("keeps clean, blocked, attention, and pending listings distinct", () => {
    const clean = plan("clean", [stage("render")]);
    const blocked = plan("blocked", [stage("publish", { blocked: "bad price" })]);
    const pending = plan("pending", [stage("render", { will_run: true })]);
    const state = batchDeployState(
      viewOf([
        reviewed(clean),
        reviewed(blocked),
        reviewed(pending),
        listingDelta("attention", { plan_failure: "invalid", failure_message: "invalid" }),
        applying(["clean", "blocked", "pending"]),
      ]),
    );

    expect(batchResult(state)).toEqual({
      terminal: false,
      succeeded: [],
      clean: ["clean"],
      failed: [],
      stale: [],
      blocked: ["blocked"],
      attention: ["attention", "blocked"],
      pending: ["clean", "pending"],
      partial: false,
    });
  });
});
