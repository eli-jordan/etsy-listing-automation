import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BatchDetail } from "../api/batches";
import type { ListingDetail } from "../types";
import { MARK_SEEN_GRACE_MS } from "./deploy/runPhases";
import { controlledClock } from "../test/clock";
import type {
  ListingSummary,
  PlanDTO,
  RunDelta,
  RunDetail,
  RunOverview,
  StagePlanDTO,
} from "../types";
import {
  runDetail as makeRunDetail,
  runSummary as makeRunSummary,
  stagePlan,
  type RunSummaryOverrides,
  type StagePlanOverrides,
} from "../test/helpers";
import {
  listingDelta,
  overviewDelta,
  phaseDelta,
  viewOf,
  type RunDeltaDraft,
} from "../test/runViews";
import * as runStreamModule from "./deploy/runStream";
import { listingSummary, fakeListings } from "../test/listings";
import { refusal } from "../test/api";
import { renderAt } from "../test/router";
import { conflict, type FakeRuns, fakeRuns } from "../test/runs";
import { BatchDeployPage } from "./BatchDeployPage";
import { type FakeBatches, fakeBatches } from "../test/batches";

let batches: FakeBatches;
beforeEach(() => {
  batches = fakeBatches();
});

function summary(name: string): ListingSummary {
  return listingSummary({
    name,
    design: "bundled-grid",
    colour_count: 1,
    status: "dirty",
    etsy_listing_id: 42,
    printify_product_id: "product",
  });
}

function stage<Name extends StagePlanDTO["stage"]>(
  stageName: Name,
  overrides: StagePlanOverrides<Name> = {},
): Extract<StagePlanDTO, { stage: Name }> {
  return stagePlan(stageName, overrides);
}

function plan(overrides: Partial<PlanDTO> = {}): PlanDTO {
  return {
    listing: "take-a-hike",
    is_live: true,
    etsy_listing_id: 42,
    publishable: false,
    stage_plans: [stage("render", { will_run: true, reason: "new preview" })],
    ...overrides,
  };
}

const CLEAN = plan({ stage_plans: [stage("render")] });
const NO_RESULT = { succeeded: 0, failed: 0, stale: 0, blocked: 0, partial: false };

/** A workspace run `batch-1` showing the view `deltas` leave, finished as its overview says. */
function run(overrides: RunSummaryOverrides = {}, ...deltas: RunDeltaDraft[]): RunDetail {
  const view = viewOf(deltas);
  return makeRunDetail({
    id: "batch-1",
    scope: "workspace",
    finished: view.overview.finished,
    ...overrides,
    view,
  });
}

/** The server's overview of a finished review: `listings` would change, whether published or not. */
function reviewed(listings: number, facts: Partial<RunOverview> = {}): RunDeltaDraft {
  const work = { listings, nothing_to_do: listings === 0 };
  return overviewDelta({
    stage: "review",
    finished: true,
    work,
    work_publishing: work,
    ...facts,
  });
}

/** The server's overview of an apply in `stage`, with `facts` over it. */
function applied(stage: "applying" | "applied", facts: Partial<RunOverview> = {}): RunDeltaDraft {
  return overviewDelta({ stage, finished: stage === "applied", ...facts });
}

/** `p` reviewed: planned, and the plan an apply must repeat, after the listings in `order`. */
function reviewedDelta(p: PlanDTO, order: string[] = [p.listing]): RunDeltaDraft {
  return listingDelta(
    p.listing,
    {
      plan: p,
      reviewed_plan: p,
      fingerprint: `fp-${p.listing}`,
      group: "change",
      status: "1 stage",
    },
    { reviewed_listing_order: order },
  );
}

/** The reviewed plan `plan-1`, queued then ready with each of `plans` planned in between;
 * every plan changes something unless `facts` say otherwise. */
function review(
  plans: PlanDTO[],
  overrides: RunSummaryOverrides = {},
  facts: RunDeltaDraft = reviewed(plans.length),
): RunDetail {
  return run(
    { id: "plan-1", phase: "ready", listings: plans.map((p) => p.listing), ...overrides },
    phaseDelta("queued"),
    ...plans.map((p, i) =>
      reviewedDelta(
        p,
        plans.slice(0, i + 1).map((each) => each.listing),
      ),
    ),
    phaseDelta("ready"),
    facts,
  );
}

/** The apply `apply-1` of `reviewed`, showing its review with `deltas` merged over it. */
function applyRun(
  phase: RunDetail["phase"],
  reviewed: RunDetail,
  ...deltas: RunDeltaDraft[]
): RunDetail {
  const seed = { ...reviewed.view, version: 0, apply_started: true };
  const view = viewOf(deltas, seed);
  return makeRunDetail({
    id: "apply-1",
    scope: "workspace",
    kind: "apply",
    phase,
    reviewed_run_id: "plan-1",
    finished: view.overview.finished,
    view,
  });
}

/** The server answers each run by its id, the first for any other; `listListings` names
 * `listings`. */
function serve(details: RunDetail[], listings: string[] = []) {
  runs.get.mockImplementation(
    async (id) => details.find((r) => r.id === id) ?? (details[0] as RunDetail),
  );
  fakeListings().listListings.mockResolvedValue(listings.map(summary));
}

function planCreated(overrides: RunSummaryOverrides = {}) {
  return runs.create.mockResolvedValue(
    makeRunSummary({ id: "plan-2", scope: "workspace", phase: "queued", ...overrides }),
  );
}

function renderPage(path = "/listings/deploy/batch-1", more: Record<string, ReactElement> = {}) {
  return renderAt(path, {
    "/listings/deploy/:runId": <BatchDeployPage />,
    "/listings": <p>listings page</p>,
    ...more,
  });
}

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

function streamStub() {
  const handles: { lastEventId?: number; onEvent: (delta: RunDelta) => void }[] = [];
  vi.spyOn(runStreamModule, "openRunStream").mockImplementation((_id, options) => {
    handles.push({
      onEvent: options.onEvent,
      ...(options.lastEventId === undefined ? {} : { lastEventId: options.lastEventId }),
    });
    return { close: vi.fn() };
  });
  return handles;
}

async function expectPlannedAgain(scope: Record<string, unknown> = { scope: "workspace" }) {
  await waitFor(() =>
    expect(runs.create).toHaveBeenCalledWith({ kind: "plan", ...scope, publish: false }),
  );
}

let runs: FakeRuns;

beforeEach(() => {
  runs = fakeRuns();
});

afterEach(() => vi.restoreAllMocks());

describe("BatchDeployPage", () => {
  beforeEach(() => {});

  it("replays a completed workspace plan as the authoritative review", async () => {
    serve(
      [
        run(
          { phase: "ready" },
          phaseDelta("queued"),
          reviewedDelta(plan()),
          phaseDelta("ready"),
          reviewed(1),
        ),
      ],
      ["take-a-hike"],
    );
    const streams = streamStub();

    renderPage();

    expect(await screen.findByRole("heading", { name: "Review all changes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /take-a-hike: 1 stage/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply 1 listing/ })).not.toBeDisabled();
    expect(streams).toHaveLength(0);
    await waitFor(() => expect(runs.seen).toHaveBeenCalledWith("batch-1"));
  });

  it("reattaches an in-progress run after loading its recorded events", async () => {
    serve([run({ phase: "planning" }, phaseDelta("queued"), phaseDelta("planning"))]);
    const streams = streamStub();

    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Planning all listings…", level: 2 }),
    ).toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(1));
    expect(streams[0]?.lastEventId).toBe(2);
  });

  it("does not unlock Apply while a required preview is still missing", async () => {
    const renderPlan = plan({
      stage_plans: [
        stage("render", {
          will_run: true,
          snapshot: {
            layers: [],
            scenes: [
              {
                scene: "front",
                template: "flat-lay",
                colour: null,
                entries: ["flat-lay"],
                state: "missing",
                preview: false,
                scene_hash: "a".repeat(64),
              },
            ],
          },
        }),
      ],
    });
    serve(
      [
        run(
          { phase: "ready" },
          phaseDelta("queued"),
          reviewedDelta(renderPlan),
          phaseDelta("previewing"),
          phaseDelta("ready"),
          reviewed(1, { previews: { required: 1, ready: 0 } }),
        ),
      ],
      ["take-a-hike"],
    );
    streamStub();

    renderPage();

    expect(
      await screen.findByText(/Preview images before applying \(0 of 1\)/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply 1 listing/ })).toBeDisabled();
  });

  it("creates an exact reviewed workspace apply and replaces the route with its run", async () => {
    const reviewed = review([plan({ listing: "alpha" }), plan({ listing: "bravo" })]);
    const apply = applyRun(
      "applying",
      reviewed,
      phaseDelta("queued"),
      phaseDelta("applying"),
      applied("applying"),
    );
    serve([reviewed, apply], ["alpha", "bravo"]);
    runs.create.mockResolvedValue(apply);
    streamStub();

    renderAt("/listings/deploy/plan-1", {
      "/listings/deploy/:runId": (
        <>
          <BatchDeployPage />
          <LocationProbe />
        </>
      ),
      "*": <LocationProbe />,
    });

    const applyButton = await screen.findByRole("button", { name: /Apply 2 listings/ });
    await userEvent.click(screen.getByRole("button", { name: "alpha: 1 stage" }));
    await userEvent.click(applyButton);

    await waitFor(() =>
      expect(runs.create).toHaveBeenCalledWith({
        kind: "apply",
        scope: "workspace",
        listings: ["alpha", "bravo"],
        expect: { alpha: "fp-alpha", bravo: "fp-bravo" },
        reviewed_run_id: "plan-1",
        publish: false,
      }),
    );
    await waitFor(() => expect(runs.get).toHaveBeenCalledWith("apply-1"));
    expect(screen.getByTestId("location")).toHaveTextContent("/listings/deploy/apply-1");
    expect(document.querySelector("dialog")).toHaveAttribute("aria-hidden", "true");
  });

  it("offers Plan again instead of Apply when the workspace is already up to date", async () => {
    serve(
      [run({ phase: "ready" }, reviewedDelta(CLEAN), phaseDelta("ready"), reviewed(0))],
      ["take-a-hike"],
    );
    planCreated();

    renderPage();

    expect(await screen.findByText("Everything is up to date.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apply/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain();
  });

  it("reviews a listing batch's run on the same page, applying and planning again by batch", async () => {
    serve([review([plan({ listing: "alpha" })], { scope: "batch", batch_id: "b1" })], ["alpha"]);
    batches.getBatch.mockResolvedValue({ label: "Autumn drop" } as BatchDetail);
    const create = runs.create.mockRejectedValue(new Error("refused"));

    renderPage("/listings/deploy/plan-1", { "/batches/:id": <p>batch page</p> });

    expect(await screen.findByRole("heading", { name: "Review batch changes" })).toBeVisible();
    expect(await screen.findByText(/Autumn drop/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /Apply 1 listing/ }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "apply",
        scope: "batch",
        batch_id: "b1",
        listings: ["alpha"],
        expect: { alpha: "fp-alpha" },
        reviewed_run_id: "plan-1",
        publish: false,
      }),
    );
    expect(await screen.findByText("Could not start the reviewed batch apply.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "← Back to batch" }));
    expect(await screen.findByText("batch page")).toBeInTheDocument();
  });

  it("plans a listing batch again by its batch", async () => {
    serve(
      [
        run(
          { scope: "batch", batch_id: "b1", phase: "ready" },
          reviewedDelta(CLEAN),
          phaseDelta("ready"),
          reviewed(0),
        ),
      ],
      ["take-a-hike"],
    );
    batches.getBatch.mockResolvedValue({ label: "Autumn drop" } as BatchDetail);
    planCreated({ scope: "batch", batch_id: "b1" });

    renderPage();

    expect(await screen.findByText("The batch plan found no changes to apply.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain({ scope: "batch", batch_id: "b1" });
  });

  it("overlays a reattached apply on the preserved review and refreshes listings after a result", async () => {
    const clock = controlledClock();
    const reviewed = review([plan({ listing: "alpha" }), plan({ listing: "bravo" })]);
    const at = "2026-09-21T10:01:00.000Z";
    serve(
      [
        reviewed,
        applyRun(
          "failed",
          reviewed,
          phaseDelta("queued"),
          phaseDelta("applying"),
          listingDelta(
            "alpha",
            { stage_runtime: { render: { kind: "applied", started_at: at, finished_at: at } } },
            { current_listing: "alpha", current_stage: "render" },
          ),
          listingDelta(
            "bravo",
            { failure_message: "bravo failed" },
            { current_listing: "bravo", result_at: at },
          ),
          phaseDelta("failed"),
          applied("applied", { result: { ...NO_RESULT, succeeded: 1, failed: 1 } }),
        ),
      ],
      ["alpha", "bravo"],
    );
    planCreated({ kind: "plan" });
    streamStub();

    renderPage("/listings/deploy/apply-1");

    expect(await screen.findByText(/1 listing succeeded/)).toBeInTheDocument();
    expect(screen.getByText(/1 listing failed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan again" })).toBeInTheDocument();
    await waitFor(() => expect(fakeListings().listListings).toHaveBeenCalledTimes(2));
    expect(runs.seen).not.toHaveBeenCalledWith("apply-1");
    await clock.advance(MARK_SEEN_GRACE_MS);
    expect(runs.seen).toHaveBeenCalledWith("apply-1");

    await clock.user.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain();
  });

  /** A review of `listing` whose apply went stale on it. */
  function staleApply(listing: string) {
    const reviewed = review([plan({ listing })]);
    serve(
      [
        reviewed,
        applyRun(
          "stale",
          reviewed,
          phaseDelta("applying"),
          listingDelta(listing, {
            failure_message: `${listing} changed after review`,
            plan: plan({ listing }),
            stale: true,
            fingerprint: null,
          }),
          phaseDelta("stale"),
          applied("applied", { result: { ...NO_RESULT, stale: 1 } }),
        ),
      ],
      [listing],
    );
  }

  it("offers Try again when the workspace plan fails before review", async () => {
    serve([
      run(
        { phase: "failed" },
        phaseDelta("planning"),
        listingDelta("alpha", {
          plan_failure: "service unavailable",
          failure_message: "service unavailable",
        }),
        phaseDelta("failed"),
        overviewDelta({ stage: "review", finished: true }),
      ),
    ]);
    planCreated({ kind: "plan" });

    renderPage();

    expect(await screen.findByText("Planning could not finish.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await expectPlannedAgain();
  });

  it("leaves an apply without cancelling it", async () => {
    const reviewed = review([]);
    serve([reviewed, applyRun("applying", reviewed, phaseDelta("applying"), applied("applying"))]);
    const cancel = runs.cancel.mockResolvedValue(false);
    streamStub();

    renderPage("/listings/deploy/apply-1");
    await screen.findByRole("heading", { name: "Applying all changes…" });
    await userEvent.click(screen.getByRole("button", { name: "← Back to listings" }));

    expect(cancel).not.toHaveBeenCalled();
    expect(await screen.findByText("listings page")).toBeInTheDocument();
  });

  it("keeps a just-finished workspace apply unseen when Back is clicked immediately", async () => {
    const clock = controlledClock();
    // Reproduces the race behind the flaky
    // test_batch_apply_leaves_reattaches_and_continues_after_stale_listing
    // browser test: handleApply's own re-navigate to this apply run's URL
    // can attach here already terminal, and an immediate Back click must not
    // let the mark-seen effect beat it -- otherwise Listings loses the
    // "View batch result" affordance entirely.
    staleApply("take-a-hike");

    renderPage("/listings/deploy/apply-1");
    await screen.findByText("Some listings became stale.");
    expect(screen.getByText(/1 listing stale/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan again" })).toBeInTheDocument();
    await clock.user.click(screen.getByRole("button", { name: "← Back to listings" }));
    await screen.findByText("listings page");
    await clock.advance(MARK_SEEN_GRACE_MS);

    expect(runs.seen).not.toHaveBeenCalledWith("apply-1");
  });

  it("drops an apply run left while it was still loading", async () => {
    let releaseApply: (run: RunDetail) => void = () => {};
    const slowApply = new Promise<RunDetail>((resolve) => {
      releaseApply = resolve;
    });
    const next = review([plan()], { id: "batch-2" });
    runs.get.mockImplementation(async (id) => (id === "apply-1" ? slowApply : next));
    fakeListings().listListings.mockResolvedValue([summary("take-a-hike")]);
    const opened = vi.spyOn(runStreamModule, "openRunStream").mockReturnValue({ close: vi.fn() });

    function GoToNextRun() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate("/listings/deploy/batch-2")}>
          next run
        </button>
      );
    }
    renderAt(
      "/listings/deploy/apply-1",
      { "/listings/deploy/:runId": <BatchDeployPage /> },
      <GoToNextRun />,
    );

    await waitFor(() => expect(runs.get).toHaveBeenCalledWith("apply-1"));
    await userEvent.click(screen.getByRole("button", { name: "next run" }));
    expect(await screen.findByRole("heading", { name: "Review all changes" })).toBeInTheDocument();

    releaseApply(applyRun("applying", next, phaseDelta("applying"), applied("applying")));
    await slowApply;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole("heading", { name: "Review all changes" })).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalledWith("apply-1", expect.anything());
  });

  function renderReview(plans: PlanDTO[], facts?: RunDeltaDraft) {
    serve(
      [review(plans, {}, facts)],
      plans.map((p) => p.listing),
    );
    streamStub();
    renderPage("/listings/deploy/plan-1");
  }

  it("opts in to publishing without planning again, naming what goes live", async () => {
    const create = runs.create.mockResolvedValue(run({ id: "apply-1", kind: "apply" }));
    renderReview(
      [
        plan({ listing: "alpha", is_live: false, publishable: true }),
        plan({ listing: "beta", is_live: true, publishable: false }),
      ],
      reviewed(2, { going_live: ["alpha"] }),
    );

    const toggle = await screen.findByRole("checkbox", { name: /Publish new listings on Etsy/ });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/On, 1 would go live/)).toBeInTheDocument();
    await userEvent.click(toggle);

    expect(toggle).toBeChecked();
    expect(create).not.toHaveBeenCalled();
    const live = screen.getByRole("list", { name: "Listings that go live" });
    expect(within(live).getByText("alpha")).toBeInTheDocument();
    expect(within(live).queryByText("beta")).toBeNull();

    await userEvent.click(await screen.findByRole("button", { name: /Apply 2 listings/ }));

    // The review's own fingerprints: the publish step is left out of them.
    await waitFor(() =>
      expect(create).toHaveBeenLastCalledWith({
        kind: "apply",
        scope: "workspace",
        listings: ["alpha", "beta"],
        expect: { alpha: "fp-alpha", beta: "fp-beta" },
        reviewed_run_id: "plan-1",
        publish: true,
      }),
    );
  });

  it("does not offer publishing when nothing would go live", async () => {
    renderReview([plan({ listing: "alpha", is_live: true, publishable: false })]);

    await screen.findByRole("button", { name: /Apply 1 listing/ });
    expect(screen.queryByRole("checkbox", { name: /Publish new listings on Etsy/ })).toBeNull();
  });

  it("can apply a set of drafts with nothing else to change, once publishing is on", async () => {
    renderReview(
      [
        plan({
          listing: "alpha",
          is_live: false,
          publishable: true,
          stage_plans: [stage("render", { will_run: false })],
        }),
      ],
      reviewed(0, {
        work_publishing: { listings: 1, nothing_to_do: false },
        going_live: ["alpha"],
      }),
    );

    expect(await screen.findByText("Everything is up to date.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Publish new listings on Etsy/ }));

    expect(screen.queryByText("Everything is up to date.")).toBeNull();
    expect(screen.getByRole("button", { name: /Apply 1 listing/ })).toBeEnabled();
  });
});

describe("BatchDeployPage: a listing deploy (one listing, drawer open)", () => {
  const PATH = "/listings/deploy/plan-1?listing=take-a-hike";

  beforeEach(() => {});

  function WhereAmI() {
    const location = useLocation();
    return <output data-testid="where">{location.pathname + location.search}</output>;
  }

  function renderListing(path = PATH) {
    return renderAt(path, {
      "/listings/deploy/:runId": (
        <>
          <BatchDeployPage />
          <WhereAmI />
        </>
      ),
      "/listings/:name": <p>editor page</p>,
      "/listings": <p>listings page</p>,
    });
  }

  /** The plan run `plan-1` of `take-a-hike`, reviewed as `p` and ready. */
  function listingReview(
    p: PlanDTO = plan(),
    overrides: RunSummaryOverrides = {},
    facts = reviewed(1),
  ): RunDetail {
    return review([p], { scope: "listings", listings: [p.listing], ...overrides }, facts);
  }

  /** The listing apply `apply-1` of `reviewed`, with `deltas` merged over its plan. */
  function listingApply(
    phase: RunDetail["phase"],
    reviewed: RunDetail,
    ...deltas: RunDeltaDraft[]
  ): RunDetail {
    const seed = { ...reviewed.view, version: 0, apply_started: true };
    const view = viewOf(deltas, seed);
    return makeRunDetail({
      id: "apply-1",
      scope: "listings",
      kind: "apply",
      phase,
      listings: reviewed.listings,
      finished: view.overview.finished,
      view,
    });
  }

  const drawer = () => screen.getByRole("dialog", { name: "take-a-hike" });

  it("opens the listing's drawer with Apply in it, and applies by its fingerprint", async () => {
    const reviewed = listingReview();
    const apply = listingApply("applying", reviewed, phaseDelta("applying"), applied("applying"));
    serve([reviewed, apply], ["take-a-hike"]);
    const create = runs.create.mockResolvedValue(apply);
    streamStub();

    renderListing();

    expect(await screen.findByRole("heading", { name: "Deploy", level: 1 })).toBeInTheDocument();
    expect(drawer()).toHaveAttribute("aria-hidden", "false");
    expect(within(drawer()).getByText("Apply will change what buyers see")).toBeInTheDocument();
    await userEvent.click(within(drawer()).getByRole("button", { name: "Apply 1 listing" }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "apply",
        scope: "listings",
        listings: ["take-a-hike"],
        expect: { "take-a-hike": "fp-take-a-hike" },
        publish: false,
      }),
    );
    expect(await screen.findByRole("heading", { name: "Applying…", level: 1 })).toBeVisible();
    expect(screen.getByTestId("where")).toHaveTextContent(
      "/listings/deploy/apply-1?listing=take-a-hike",
    );
    expect(drawer()).toHaveAttribute("aria-hidden", "false");
    expect(within(drawer()).getByText("Live progress for this listing")).toBeInTheDocument();
  });

  it("says a queued plan waits for the backup, then cancels it on Back and returns to the editor", async () => {
    serve([
      run(
        { id: "plan-1", scope: "listings", phase: "queued", waiting_for_backup: true },
        phaseDelta("queued"),
      ),
    ]);
    const cancel = runs.cancel.mockResolvedValue(true);
    streamStub();

    renderListing();

    expect(await within(drawer()).findByText("Waiting for backup")).toBeInTheDocument();
    await userEvent.click(within(drawer()).getByRole("button", { name: "← Back to editor" }));

    expect(cancel).toHaveBeenCalledWith("plan-1");
    expect(await screen.findByText("editor page")).toBeInTheDocument();
  });

  it("waits for an Apply click to register its run before leaving", async () => {
    const reviewed = listingReview();
    serve([reviewed], ["take-a-hike"]);
    let created: (value: Awaited<ReturnType<typeof runs.create>>) => void = () => {};
    runs.create.mockReturnValue(
      new Promise((resolve) => {
        created = resolve;
      }),
    );
    const cancel = runs.cancel.mockResolvedValue(true);
    streamStub();

    renderListing();
    await userEvent.click(await within(drawer()).findByRole("button", { name: "Apply 1 listing" }));
    await userEvent.click(screen.getByRole("button", { name: "← Back to editor" }));
    expect(screen.queryByText("editor page")).toBeNull();

    created(makeRunSummary({ id: "apply-1", kind: "apply" }));
    expect(await screen.findByText("editor page")).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
  });

  it("plans again from the drawer, following a run already holding the listing", async () => {
    serve([listingReview()], ["take-a-hike"]);
    const create = runs.create.mockResolvedValue(conflict("plan-9"));
    streamStub();

    renderListing();
    await userEvent.click(await within(drawer()).findByRole("button", { name: "Plan again" }));

    expect(create).toHaveBeenCalledWith({
      kind: "plan",
      scope: "listings",
      listings: ["take-a-hike"],
      publish: false,
    });
    await waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent(
        "/listings/deploy/plan-9?listing=take-a-hike",
      ),
    );
  });

  const LIVE = { x: 0.5, y: 0.42, scale: 0.9, angle: 0 };
  /** A review of `take-a-hike` whose Printify placement moved to `LIVE`. */
  const drifted = () =>
    listingReview(
      plan({
        stage_plans: [
          stage("printify_product", {
            will_run: true,
            drift: [
              {
                path: "placement.default",
                last_applied: { x: 0.5, y: 0.35, scale: 0.8, angle: 0 },
                live: LIVE,
                live_label: "x 0.500, y 0.420, scale 0.900",
              },
            ],
          }),
        ],
      }),
    );
  const pickPrintifyPlacement = async () =>
    userEvent.click(
      await within(drawer()).findByRole("button", { name: "Use Printify’s placement" }),
    );

  it("pins Printify's placement, then plans again", async () => {
    serve([drifted()], ["take-a-hike"]);
    const patch = fakeListings().patchListing.mockResolvedValue({} as ListingDetail);
    planCreated({ id: "plan-2", scope: "listings" });
    streamStub();

    renderListing();
    await pickPrintifyPlacement();

    expect(patch).toHaveBeenCalledWith("take-a-hike", {
      printify_placement: { default: LIVE },
    });
    await expectPlannedAgain({ scope: "listings", listings: ["take-a-hike"] });
  });

  it("says so when Printify's placement cannot be saved", async () => {
    serve([drifted()], ["take-a-hike"]);
    fakeListings().patchListing.mockResolvedValue(refusal(422, "no"));
    streamStub();

    renderListing();
    await pickPrintifyPlacement();

    expect(
      await within(drawer()).findByText(
        "Could not save Printify's placement to this listing. Try again.",
      ),
    ).toBeInTheDocument();
    expect(runs.create).not.toHaveBeenCalled();
  });

  const DELETED = "This listing was deleted on Etsy.\nCreate it again or unlink it.";
  const BLOCKED_REVIEW = reviewed(0, {
    work: { listings: 0, nothing_to_do: false },
    work_publishing: { listings: 0, nothing_to_do: false },
  });

  it.each([
    ["Create it again", "recreate", null],
    ["Unlink", "unlink", "editor page"],
  ] as const)("relinks a listing deleted on Etsy: %s", async (button, choice, lands) => {
    serve(
      [
        listingReview(
          plan({ stage_plans: [stage("render", { blocked: DELETED })] }),
          {},
          BLOCKED_REVIEW,
        ),
      ],
      ["take-a-hike"],
    );
    const relink = fakeListings().relinkDeletedListing.mockResolvedValue(undefined);
    planCreated({ id: "plan-2", scope: "listings" });
    streamStub();

    renderListing();
    const action = await within(drawer()).findByRole("button", { name: button });
    expect(screen.queryByText("Everything is up to date.")).not.toBeInTheDocument();
    expect(within(drawer()).getAllByText(/This listing was deleted on Etsy/)[0]).toBeVisible();
    await userEvent.click(action);

    expect(relink).toHaveBeenCalledWith("take-a-hike", choice);
    if (lands === null) {
      await expectPlannedAgain({ scope: "listings", listings: ["take-a-hike"] });
    } else {
      expect(await screen.findByText(lands)).toBeInTheDocument();
    }
  });

  it("says why a relink failed and stays", async () => {
    serve(
      [
        listingReview(
          plan({ stage_plans: [stage("render", { blocked: DELETED })] }),
          {},
          BLOCKED_REVIEW,
        ),
      ],
      ["take-a-hike"],
    );
    fakeListings().relinkDeletedListing.mockResolvedValue(refusal(422, "Etsy is down"));
    streamStub();

    renderListing();
    await userEvent.click(await within(drawer()).findByRole("button", { name: "Unlink" }));

    expect(await within(drawer()).findByText("Etsy is down")).toBeInTheDocument();
  });

  it("says so in the drawer when an apply cannot be started", async () => {
    serve([listingReview()], ["take-a-hike"]);
    runs.create.mockRejectedValue(new Error("refused"));
    streamStub();

    renderListing();
    await userEvent.click(await within(drawer()).findByRole("button", { name: "Apply 1 listing" }));

    expect(
      await within(drawer()).findByText("Could not start the apply. Try again."),
    ).toBeInTheDocument();
    expect(within(drawer()).getByRole("button", { name: "Apply 1 listing" })).toBeEnabled();
  });

  it("ends an apply with Back to the editor and the listing on Etsy", async () => {
    const reviewed = listingReview();
    serve(
      [reviewed, listingApply("applied", reviewed, phaseDelta("applied"), applied("applied"))],
      ["take-a-hike"],
    );
    streamStub();

    renderListing("/listings/deploy/apply-1?listing=take-a-hike");

    expect(await within(drawer()).findByText("Deployed.")).toBeInTheDocument();
    expect(within(drawer()).getByRole("link", { name: /Open on Etsy/ })).toHaveAttribute(
      "href",
      expect.stringContaining("42"),
    );
    await userEvent.click(within(drawer()).getByRole("button", { name: "← Back to editor" }));
    expect(await screen.findByText("editor page")).toBeInTheDocument();
  });

  it("returns to Listings once the apply removed the listing", async () => {
    const reviewed = listingReview();
    serve(
      [reviewed, listingApply("applied", reviewed, phaseDelta("applied"), applied("applied"))],
      [],
    );
    streamStub();

    renderListing("/listings/deploy/apply-1?listing=take-a-hike");

    const back = await within(drawer()).findByRole("button", { name: "← Back to listings" });
    expect(within(drawer()).queryByRole("link", { name: /Open on Etsy/ })).toBeNull();
    await userEvent.click(back);
    expect(await screen.findByText("listings page")).toBeInTheDocument();
  });

  it("offers Plan again for a cancelled plan", async () => {
    serve([
      run(
        { id: "plan-1", scope: "listings", phase: "cancelled" },
        phaseDelta("cancelled"),
        overviewDelta({ stage: "review", finished: true }),
      ),
    ]);
    planCreated({ id: "plan-2", scope: "listings" });
    streamStub();

    renderListing();
    await userEvent.click(await within(drawer()).findByRole("button", { name: "Plan again" }));

    await expectPlannedAgain({ scope: "listings", listings: ["take-a-hike"] });
  });

  it("reattaches from the last event when a run's stream drops", async () => {
    serve([run({ id: "plan-1", scope: "listings", phase: "planning" }, phaseDelta("planning"))]);
    const errors: ((error: unknown) => void)[] = [];
    vi.spyOn(runStreamModule, "openRunStream").mockImplementation((_id, options) => {
      errors.push(options.onError ?? (() => {}));
      return { close: vi.fn() };
    });

    renderListing();
    await waitFor(() => expect(errors).toHaveLength(1));
    errors[0]?.(new Error("dropped"));

    await waitFor(() => expect(errors).toHaveLength(2));
    expect(runs.get).toHaveBeenCalledTimes(2);
  });
});
