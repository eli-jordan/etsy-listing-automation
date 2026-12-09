import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as batchesApi from "../api/batches";
import type { BatchDetail } from "../api/batches";
import * as listingsApi from "../api/listings";
import * as runsApi from "../api/runs";
import { MARK_SEEN_GRACE_MS } from "./deploy/runPhases";
import { controlledClock } from "../test/clock";
import type { ListingSummary, PlanDTO, RunDetail, RunEvent, StagePlanDTO } from "../types";
import {
  runDetail as makeRunDetail,
  runSummary as makeRunSummary,
  stagePlan,
  type RunSummaryOverrides,
  type StagePlanOverrides,
} from "../test/helpers";
import { numbered, phaseEvent, plannedEvent, type RunEventDraft } from "../test/runEvents";
import * as runStreamModule from "./deploy/runStream";
import { BatchDeployPage } from "./BatchDeployPage";

function summary(name: string): ListingSummary {
  return {
    name,
    garment_profile: "comfort-colors-1717",
    design: "bundled-grid",
    colour_count: 1,
    kind: "stock",
    status: "dirty",
    issue_counts: { block: 0, warn: 0 },
    gestures: [],
    etsy_listing_id: 42,
    printify_product_id: "product",
  };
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

/** A workspace run `batch-1` whose events are `events`, numbered from 1. */
function run(overrides: RunSummaryOverrides = {}, ...events: RunEventDraft[]): RunDetail {
  return makeRunDetail({
    id: "batch-1",
    scope: "workspace",
    ...overrides,
    events: numbered(events),
  });
}

/** The reviewed plan `plan-1`, queued then ready with each of `plans` planned in between. */
function review(plans: PlanDTO[], overrides: RunSummaryOverrides = {}): RunDetail {
  return run(
    { id: "plan-1", phase: "ready", listings: plans.map((p) => p.listing), ...overrides },
    phaseEvent("queued"),
    ...plans.map((p) => plannedEvent(p)),
    phaseEvent("ready"),
  );
}

function applyRun(phase: RunDetail["phase"], ...events: RunEventDraft[]): RunDetail {
  return run({ id: "apply-1", kind: "apply", phase, reviewed_run_id: "plan-1" }, ...events);
}

/** `getRun` answers each run by its id, the first for any other; `listListings` names `listings`. */
function serve(runs: RunDetail[], listings: string[] = []) {
  vi.spyOn(runsApi, "getRun").mockImplementation(
    async (id) => runs.find((r) => r.id === id) ?? (runs[0] as RunDetail),
  );
  vi.spyOn(listingsApi, "listListings").mockResolvedValue(listings.map(summary));
}

function planCreated(overrides: RunSummaryOverrides = {}) {
  return vi.spyOn(runsApi, "createRun").mockResolvedValue({
    kind: "created",
    run: makeRunSummary({ id: "plan-2", scope: "workspace", phase: "queued", ...overrides }),
  });
}

function renderPage(path = "/listings/deploy/batch-1", routes: ReactNode = null) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/listings/deploy/:runId" element={<BatchDeployPage />} />
        <Route path="/listings" element={<p>listings page</p>} />
        {routes}
      </Routes>
    </MemoryRouter>,
  );
}

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

function streamStub() {
  const handles: { lastEventId?: number; onEvent: (event: RunEvent) => void }[] = [];
  vi.spyOn(runStreamModule, "openRunStream").mockImplementation((_id, options) => {
    handles.push({
      onEvent: options.onEvent,
      ...(options.lastEventId === undefined ? {} : { lastEventId: options.lastEventId }),
    });
    return { close: vi.fn() };
  });
  return handles;
}

async function expectPlannedAgain(scope: Record<string, string> = { scope: "workspace" }) {
  await waitFor(() =>
    expect(runsApi.createRun).toHaveBeenCalledWith({ kind: "plan", ...scope, publish: false }),
  );
}

afterEach(() => vi.restoreAllMocks());

describe("BatchDeployPage", () => {
  beforeEach(() => {
    vi.spyOn(runsApi, "markRunSeen").mockResolvedValue(undefined);
  });

  it("replays a completed workspace plan as the authoritative review", async () => {
    serve(
      [run({ phase: "ready" }, phaseEvent("queued"), plannedEvent(plan()), phaseEvent("ready"))],
      ["take-a-hike"],
    );
    const streams = streamStub();

    renderPage();

    expect(await screen.findByRole("heading", { name: "Review all changes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /take-a-hike: 1 stage/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apply 1 listing/ })).not.toBeDisabled();
    expect(streams).toHaveLength(0);
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("batch-1"));
  });

  it("does not treat an individual or apply run as a workspace review", async () => {
    serve(
      [
        run(
          { kind: "apply", scope: "listings", phase: "applying" },
          phaseEvent("applying"),
          plannedEvent(plan(), "unreviewed"),
        ),
      ],
      ["take-a-hike"],
    );

    renderPage();

    expect(
      await screen.findByText("This URL is not a workspace planning run. Return to Listings."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Review all changes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /take-a-hike: 1 stage/ })).not.toBeInTheDocument();
  });

  it("reattaches an in-progress run after loading its recorded events", async () => {
    serve([run({ phase: "planning" }, phaseEvent("queued"), phaseEvent("planning"))]);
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
            scenes: [
              {
                scene: "front",
                template: "flat-lay",
                colour: null,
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
          phaseEvent("queued"),
          plannedEvent(renderPlan),
          phaseEvent("previewing"),
          phaseEvent("ready"),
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
    const apply = applyRun("applying", phaseEvent("queued"), phaseEvent("applying"));
    serve(
      [review([plan({ listing: "alpha" }), plan({ listing: "bravo" })]), apply],
      ["alpha", "bravo"],
    );
    vi.spyOn(runsApi, "createRun").mockResolvedValue({ kind: "created", run: apply });
    streamStub();

    render(
      <MemoryRouter initialEntries={["/listings/deploy/plan-1"]}>
        <Routes>
          <Route
            path="/listings/deploy/:runId"
            element={
              <>
                <BatchDeployPage />
                <LocationProbe />
              </>
            }
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const applyButton = await screen.findByRole("button", { name: /Apply 2 listings/ });
    await userEvent.click(screen.getByRole("button", { name: "alpha: 1 stage" }));
    await userEvent.click(applyButton);

    await waitFor(() =>
      expect(runsApi.createRun).toHaveBeenCalledWith({
        kind: "apply",
        scope: "workspace",
        listings: ["alpha", "bravo"],
        expect: { alpha: "fp-alpha", bravo: "fp-bravo" },
        reviewed_run_id: "plan-1",
        publish: false,
      }),
    );
    await waitFor(() => expect(runsApi.getRun).toHaveBeenCalledWith("apply-1"));
    expect(screen.getByTestId("location")).toHaveTextContent("/listings/deploy/apply-1");
    expect(document.querySelector("dialog")).toHaveAttribute("aria-hidden", "true");
  });

  it("offers Plan again instead of Apply when the workspace is already up to date", async () => {
    serve([run({ phase: "ready" }, plannedEvent(CLEAN), phaseEvent("ready"))], ["take-a-hike"]);
    planCreated();

    renderPage();

    expect(await screen.findByText("Everything is up to date.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Apply/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain();
  });

  it("reviews a listing batch's run on the same page, applying and planning again by batch", async () => {
    serve([review([plan({ listing: "alpha" })], { scope: "batch", batch_id: "b1" })], ["alpha"]);
    vi.spyOn(batchesApi, "getBatch").mockResolvedValue({ label: "Autumn drop" } as BatchDetail);
    const create = vi.spyOn(runsApi, "createRun").mockRejectedValue(new Error("refused"));

    renderPage(
      "/listings/deploy/plan-1",
      <Route path="/batches/:id" element={<p>batch page</p>} />,
    );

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
          plannedEvent(CLEAN),
          phaseEvent("ready"),
        ),
      ],
      ["take-a-hike"],
    );
    vi.spyOn(batchesApi, "getBatch").mockResolvedValue({ label: "Autumn drop" } as BatchDetail);
    planCreated({ scope: "batch", batch_id: "b1" });

    renderPage();

    expect(await screen.findByText("The batch plan found no changes to apply.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain({ scope: "batch", batch_id: "b1" });
  });

  it("overlays a reattached apply on the preserved review and refreshes listings after a result", async () => {
    const clock = controlledClock();
    serve(
      [
        review([plan({ listing: "alpha" }), plan({ listing: "bravo" })]),
        applyRun(
          "failed",
          phaseEvent("queued"),
          phaseEvent("applying"),
          { type: "stage_applying", listing: "alpha", stage: "render" },
          { type: "stage_applied", listing: "alpha", stage: "render" },
          { type: "listing_failed", listing: "bravo", message: "bravo failed" },
          phaseEvent("failed"),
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
    await waitFor(() => expect(listingsApi.listListings).toHaveBeenCalledTimes(2));
    expect(runsApi.markRunSeen).not.toHaveBeenCalledWith("apply-1");
    await clock.advance(MARK_SEEN_GRACE_MS);
    expect(runsApi.markRunSeen).toHaveBeenCalledWith("apply-1");

    await clock.user.click(screen.getByRole("button", { name: "Plan again" }));
    await expectPlannedAgain();
  });

  /** A review of `listing` whose apply went stale on it. */
  function staleApply(listing: string) {
    serve(
      [
        review([plan({ listing })]),
        applyRun(
          "stale",
          phaseEvent("applying"),
          {
            type: "listing_failed",
            listing,
            message: `${listing} changed after review`,
            stale_plan: plan({ listing }),
          },
          phaseEvent("stale"),
        ),
      ],
      [listing],
    );
  }

  it("shows a stale result and keeps Plan again available", async () => {
    staleApply("alpha");

    renderPage("/listings/deploy/apply-1");

    expect(await screen.findByText("Some listings became stale.")).toBeInTheDocument();
    expect(screen.getByText(/1 listing stale/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan again" })).toBeInTheDocument();
  });

  it("offers Try again when the workspace plan fails before review", async () => {
    serve([
      run(
        { phase: "failed" },
        phaseEvent("planning"),
        { type: "listing_failed", listing: "alpha", message: "service unavailable" },
        phaseEvent("failed"),
      ),
    ]);
    planCreated({ kind: "plan" });

    renderPage();

    expect(await screen.findByText("Planning could not finish.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await expectPlannedAgain();
  });

  it("leaves an apply without cancelling it", async () => {
    serve([review([]), applyRun("applying", phaseEvent("applying"))]);
    const cancel = vi.spyOn(runsApi, "cancelRun").mockResolvedValue(false);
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
    await clock.user.click(screen.getByRole("button", { name: "← Back to listings" }));
    await screen.findByText("listings page");
    await clock.advance(MARK_SEEN_GRACE_MS);

    expect(runsApi.markRunSeen).not.toHaveBeenCalledWith("apply-1");
  });

  it("drops an apply run left while its reviewed plan was still loading", async () => {
    let releaseReview: (run: RunDetail) => void = () => {};
    const staleReview = new Promise<RunDetail>((resolve) => {
      releaseReview = resolve;
    });
    const apply = applyRun("applying", phaseEvent("applying"));
    const next = review([plan()], { id: "batch-2" });
    vi.spyOn(runsApi, "getRun").mockImplementation(async (id) => {
      if (id === "apply-1") return apply;
      if (id === "plan-1") return staleReview;
      return next;
    });
    vi.spyOn(listingsApi, "listListings").mockResolvedValue([summary("take-a-hike")]);
    const opened = vi.spyOn(runStreamModule, "openRunStream").mockReturnValue({ close: vi.fn() });

    function GoToNextRun() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate("/listings/deploy/batch-2")}>
          next run
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={["/listings/deploy/apply-1"]}>
        <GoToNextRun />
        <Routes>
          <Route path="/listings/deploy/:runId" element={<BatchDeployPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(runsApi.getRun).toHaveBeenCalledWith("plan-1"));
    await userEvent.click(screen.getByRole("button", { name: "next run" }));
    expect(await screen.findByRole("heading", { name: "Review all changes" })).toBeInTheDocument();

    releaseReview(run({ id: "plan-1", phase: "ready" }));
    await staleReview;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole("heading", { name: "Review all changes" })).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalledWith("apply-1", expect.anything());
  });

  function renderReview(plans: PlanDTO[]) {
    serve(
      [review(plans)],
      plans.map((p) => p.listing),
    );
    streamStub();
    renderPage("/listings/deploy/plan-1");
  }

  it("opts in to publishing without planning again, naming what goes live", async () => {
    const create = vi
      .spyOn(runsApi, "createRun")
      .mockResolvedValue({ kind: "created", run: run({ id: "apply-1", kind: "apply" }) });
    renderReview([
      plan({ listing: "alpha", is_live: false, publishable: true }),
      plan({ listing: "beta", is_live: true, publishable: false }),
    ]);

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
    renderReview([
      plan({
        listing: "alpha",
        is_live: false,
        publishable: true,
        stage_plans: [stage("render", { will_run: false })],
      }),
    ]);

    expect(await screen.findByText("Everything is up to date.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Publish new listings on Etsy/ }));

    expect(screen.queryByText("Everything is up to date.")).toBeNull();
    expect(screen.getByRole("button", { name: /Apply 1 listing/ })).toBeEnabled();
  });
});
