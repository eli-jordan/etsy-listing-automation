import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as listingsApi from "../api/listings";
import * as runsApi from "../api/runs";
import { MARK_SEEN_GRACE_MS } from "./deploy/runPhases";
import { controlledClock } from "../test/clock";
import { DeployPage } from "./DeployPage";
import * as runStreamModule from "./deploy/runStream";
import type { ListingDetail, PlanDTO, RunEvent, RunSummary, StagePlanDTO } from "../types";
import {
  runDetail as makeRunDetail,
  runSummary as makeRunSummary,
  stagePlan,
  type RunSummaryOverrides,
  type StagePlanOverrides,
} from "../test/helpers";
import { numbered, phaseEvent, plannedEvent, type RunEventDraft } from "../test/runEvents";
import { listingDetail } from "../test/listings";

/**
 * The route: reattach or start, composing the reducer/comparison/presentation
 * pieces (docs/features/deploy-20260917/spec.md decision 9). `openRunStream` is stubbed --
 * its own wire-format parsing is `runStream.test.ts`'s job -- and its
 * `onEvent` callback is captured so a test can fire the exact events a real
 * run would, in order, the same shape `deployState.test.ts` already proves
 * the reducer handles.
 */

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    status: "dirty",
    etsy_listing_id: 1698234512,
    printify_product_id: "abc123",
    ...over,
  });
}

function stage<Name extends StagePlanDTO["stage"]>(
  overrides: StagePlanOverrides<Name> & { stage: Name },
): Extract<StagePlanDTO, { stage: Name }> {
  const { stage: stageName, ...fields } = overrides;
  return stagePlan(stageName, fields as StagePlanOverrides<Name>);
}

function plan(stagePlans: StagePlanDTO[]): PlanDTO {
  return {
    listing: "take-a-hike",
    is_live: true,
    etsy_listing_id: 1698234512,
    publishable: false,
    stage_plans: stagePlans,
  };
}

const RENDER_PLAN = plan([stage({ stage: "render", will_run: true, reason: "x" })]);

function runSummary(over: RunSummaryOverrides = {}): RunSummary {
  return makeRunSummary({ created_at: "2026-09-17T10:00:00Z", ...over });
}

function created(over: RunSummaryOverrides): runsApi.CreateRunResult {
  return { kind: "created", run: runSummary(over) };
}

type CreateAnswer = runsApi.CreateRunResult | Promise<runsApi.CreateRunResult> | Error;

/** `createRun` gives each of `answers` once, in order, and the last one from then on. */
function answerCreate(...answers: CreateAnswer[]) {
  const create = vi.spyOn(runsApi, "createRun");
  answers.forEach((answer, index) => {
    const result = answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    result.catch(() => {});
    if (index === answers.length - 1) create.mockImplementation(() => result);
    else create.mockReturnValueOnce(result);
  });
  return create;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/listings/take-a-hike/deploy"]}>
      <Routes>
        <Route path="/listings/:name/deploy" element={<DeployPage />} />
        <Route path="/listings/:name" element={<p>editor page</p>} />
        <Route path="/listings" element={<p>listings page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

type StreamHandle = { onEvent: (e: RunEvent) => void };

/** Captures the `onEvent` callback `DeployPage` registers, so a test can
 * fire events the way the real SSE stream would -- one at a time, in order. */
function stubStream() {
  const handles: StreamHandle[] = [];
  vi.spyOn(runStreamModule, "openRunStream").mockImplementation((_id, options) => {
    handles.push({ onEvent: options.onEvent });
    return { close: vi.fn() };
  });
  return handles;
}

/** No run in progress: the page starts a plan, which `createRun` answers with `answers`. */
function startFresh(...answers: CreateAnswer[]) {
  vi.spyOn(runsApi, "currentRun").mockResolvedValue(null);
  const create = answerCreate(...answers);
  const handles = stubStream();
  renderPage();
  return { create, handles };
}

/** The first stream the page opened, once it has. */
async function firstStream(handles: StreamHandle[]): Promise<StreamHandle> {
  await waitFor(() => expect(handles).toHaveLength(1));
  return handles[0] as StreamHandle;
}

function fire(handle: StreamHandle, first: number, ...drafts: RunEventDraft[]) {
  numbered(drafts, first).forEach((event) => handle.onEvent(event));
}

/** A plan run that has planned `listingPlan` as `fingerprint` and is ready for review. */
function planReady(handle: StreamHandle, fingerprint: string, listingPlan = RENDER_PLAN) {
  fire(
    handle,
    1,
    phaseEvent("planning"),
    plannedEvent(listingPlan, fingerprint),
    phaseEvent("ready"),
  );
}

/** The run in progress is `over`, with `events` recorded so far. */
function reattach(over: RunSummaryOverrides, ...events: RunEventDraft[]) {
  vi.spyOn(runsApi, "currentRun").mockResolvedValue(runSummary(over));
  vi.spyOn(runsApi, "getRun").mockResolvedValue(
    makeRunDetail({ created_at: "2026-09-17T10:00:00Z", ...over, events: numbered(events) }),
  );
}

function appliedRun(id: string, ...events: RunEventDraft[]) {
  reattach({ id, kind: "apply", phase: "applied" }, ...events, phaseEvent("applied"));
}

beforeEach(() => {
  // Every test spies on the specific calls it cares about; these are
  // fired from background effects (marking a run seen, re-deriving status
  // after apply) that most tests below don't otherwise touch, and an
  // unmocked one would hit the real `openapi-fetch` client against a
  // relative URL jsdom cannot resolve.
  vi.spyOn(runsApi, "markRunSeen").mockResolvedValue(undefined);
  vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
  vi.spyOn(listingsApi, "tryGetListing").mockResolvedValue(detail());
});

afterEach(() => vi.restoreAllMocks());

describe("DeployPage: starting fresh", () => {
  it("saves nothing pending (already the route's own job), plans, and enables Apply once ready", async () => {
    const { create, handles } = startFresh(created({ id: "run-1" }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "plan",
        scope: "listings",
        listings: ["take-a-hike"],
        publish: false,
      }),
    );
    planReady(
      await firstStream(handles),
      "fp-1",
      plan([stage({ stage: "render", will_run: true, reason: "referenced scenes changed" })]),
    );

    expect(await screen.findByRole("button", { name: "Apply" })).toBeEnabled();
    expect(screen.getByText("Apply will change what buyers see")).toBeInTheDocument();
    // Reaching "ready" is terminal for a plan run, so it is marked seen
    // right away (decision 9) -- waited on so the assertion is made under
    // this test's own mocks, not a later one's.
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-1"));
  });

  it("disables Apply while blocked stages leave nothing runnable", async () => {
    const { handles } = startFresh(created({ id: "run-2" }));

    planReady(
      await firstStream(handles),
      "fp-2",
      plan([stage({ stage: "publish", blocked: "no shop configured" })]),
    );

    expect(await screen.findByRole("button", { name: "Apply" })).toBeDisabled();
    expect(screen.getByText("This deploy can’t go ahead yet")).toBeInTheDocument();
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-2"));
  });
});

describe("DeployPage: while a backup pauses deploys", () => {
  it("says the queued plan is waiting for backup until it starts planning", async () => {
    const { handles } = startFresh(created({ id: "run-1", waiting_for_backup: true }));

    expect(await screen.findByRole("heading", { name: "Waiting for backup" })).toBeInTheDocument();
    expect(screen.getByText("Waiting for backup…")).toBeInTheDocument();
    expect(screen.getByText("Waiting for the backup to finish.")).toBeInTheDocument();
    fire(await firstStream(handles), 2, phaseEvent("planning"));
    expect(await screen.findByRole("heading", { name: "Planning…" })).toBeInTheDocument();
    expect(screen.queryByText("Waiting for backup…")).not.toBeInTheDocument();
  });

  it("says so when reattaching to a run the backup holds", async () => {
    reattach({ id: "run-1", waiting_for_backup: true }, phaseEvent("queued"));
    stubStream();

    renderPage();

    expect(await screen.findByRole("heading", { name: "Waiting for backup" })).toBeInTheDocument();
  });
});

describe("DeployPage: reattaching", () => {
  it("rebuilds from RunDetail and keeps streaming for an active run", async () => {
    reattach({ id: "run-3", phase: "planning" }, phaseEvent("queued"), phaseEvent("planning"));
    const handles = stubStream();

    renderPage();

    expect(await screen.findByText("Planning…")).toBeInTheDocument();
    fire(await firstStream(handles), 3, plannedEvent(RENDER_PLAN, "fp-3"), phaseEvent("ready"));

    expect(await screen.findByRole("button", { name: "Apply" })).toBeEnabled();
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-3"));
  });

  it("shows a finished, unseen run's result without opening a stream", async () => {
    const clock = controlledClock();
    appliedRun(
      "run-4",
      phaseEvent("queued"),
      plannedEvent(RENDER_PLAN, "fp-4"),
      phaseEvent("applying"),
      { type: "stage_applying", listing: "take-a-hike", stage: "render" },
      { type: "stage_applied", listing: "take-a-hike", stage: "render" },
    );
    const handles = stubStream();

    renderPage();

    expect(await screen.findByText("Deployed.")).toBeInTheDocument();
    expect(handles).toHaveLength(0);
    expect(runsApi.markRunSeen).not.toHaveBeenCalledWith("run-4");
    await clock.advance(MARK_SEEN_GRACE_MS);
    expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-4");
  });

  it("opens the listing on Etsy by the id re-read after apply", async () => {
    // A first deploy: the listing had no Etsy id when planned, and has one
    // only once apply has created the draft.
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ etsy_listing_id: null }));
    vi.spyOn(listingsApi, "tryGetListing").mockResolvedValue(
      detail({ etsy_listing_id: 4412093857 }),
    );
    appliedRun("run-new", plannedEvent(RENDER_PLAN, "fp-new"));
    stubStream();

    renderPage();

    expect(await screen.findByRole("link", { name: /Open on Etsy/ })).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/shops/me/listing-editor/edit/4412093857",
    );
  });

  it("keeps a just-finished apply unseen when Back is clicked immediately", async () => {
    const clock = controlledClock();
    appliedRun("run-fast-apply", plannedEvent(RENDER_PLAN, "fp-fast"));
    stubStream();

    renderPage();
    expect(await screen.findByText("Deployed.")).toBeInTheDocument();
    await clock.user.click(screen.getByRole("button", { name: /Back to editor/ }));
    await clock.advance(MARK_SEEN_GRACE_MS);

    expect(runsApi.markRunSeen).not.toHaveBeenCalledWith("run-fast-apply");
    expect(screen.getByText("editor page")).toBeInTheDocument();
  });
});

describe("DeployPage: Back", () => {
  it("cancels the plan run before leaving while it is still under review", async () => {
    vi.spyOn(runsApi, "cancelRun").mockResolvedValue(true);
    startFresh(created({ id: "run-5" }));

    await userEvent.click(await screen.findByRole("button", { name: /Back/ }));

    await waitFor(() => expect(runsApi.cancelRun).toHaveBeenCalledWith("run-5"));
    expect(await screen.findByText("editor page")).toBeInTheDocument();
  });

  it("does not cancel an apply in progress, and still leaves", async () => {
    reattach(
      { id: "run-6", kind: "apply", phase: "applying" },
      phaseEvent("queued"),
      phaseEvent("applying"),
    );
    const cancelSpy = vi.spyOn(runsApi, "cancelRun").mockResolvedValue(true);
    stubStream();

    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /Back/ }));

    expect(await screen.findByText("editor page")).toBeInTheDocument();
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it("waits for an apply click to register its run before leaving", async () => {
    let resolveApply!: (result: runsApi.CreateRunResult) => void;
    const applyStarted = new Promise<runsApi.CreateRunResult>((resolve) => {
      resolveApply = resolve;
    });
    const cancelSpy = vi.spyOn(runsApi, "cancelRun").mockResolvedValue(true);
    const { handles } = startFresh(created({ id: "run-9" }), applyStarted);

    fire(await firstStream(handles), 1, plannedEvent(RENDER_PLAN, "fp-9"), phaseEvent("ready"));

    await userEvent.click(await screen.findByRole("button", { name: "Apply" }));
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    expect(screen.queryByText("editor page")).not.toBeInTheDocument();

    resolveApply(created({ id: "run-10", kind: "apply" }));
    expect(await screen.findByText("editor page")).toBeInTheDocument();
    expect(cancelSpy).not.toHaveBeenCalled();
  });
});

describe("DeployPage: Apply", () => {
  it("moves stages above a collapsed approved comparison while apply is running", async () => {
    reattach(
      { id: "run-applying", kind: "apply", phase: "applying" },
      phaseEvent("applying"),
      plannedEvent(
        plan([stage({ stage: "publish", will_run: true, reason: "publish it" })]),
        "fp-applying",
      ),
      {
        type: "stage_applying",
        listing: "take-a-hike",
        stage: "publish",
        occurred_at: "2026-09-17T10:00:00Z",
      },
    );
    stubStream();

    renderPage();

    const stages = await screen.findByText("What apply will do");
    const disclosure = screen.getByText("View approved before-and-after comparison");
    const details = disclosure.closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(
      stages.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("sends the reviewed plan's fingerprint", async () => {
    const { create, handles } = startFresh(
      created({ id: "run-7" }),
      created({ id: "run-8", kind: "apply", phase: "queued" }),
    );

    fire(await firstStream(handles), 1, plannedEvent(RENDER_PLAN, "fp-7"), phaseEvent("ready"));
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-7"));

    await userEvent.click(await screen.findByRole("button", { name: "Apply" }));

    expect(screen.getByText("View approved before-and-after comparison")).toBeInTheDocument();

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "apply",
        scope: "listings",
        listings: ["take-a-hike"],
        expect: { "take-a-hike": "fp-7" },
        publish: false,
      }),
    );
  });
});

describe("DeployPage: when the connection fails", () => {
  /** The stream's error callbacks, in the order the page opened them. */
  function captureStreamErrors() {
    const errors: ((error: unknown) => void)[] = [];
    const open = vi.spyOn(runStreamModule, "openRunStream").mockImplementation((_id, options) => {
      if (options.onError) errors.push(options.onError);
      return { close: vi.fn() };
    });
    return { errors, open };
  }

  it("reattaches from the last event when a run's stream drops", async () => {
    vi.spyOn(runsApi, "currentRun").mockResolvedValue(null);
    answerCreate(created({ id: "run-1" }));
    const events: RunEvent[] = [{ type: "phase", id: 7, phase: "planning" }];
    vi.spyOn(runsApi, "getRun").mockResolvedValue(makeRunDetail({ id: "run-1", events }));
    const { errors, open } = captureStreamErrors();

    renderPage();
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(errors).toHaveLength(1);
    errors[0]?.(new Error("dropped"));

    await waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(open.mock.lastCall?.[1].lastEventId).toBe(7);
  });

  it("does not reconnect a stream that drops after Back", async () => {
    vi.spyOn(runsApi, "currentRun").mockResolvedValue(null);
    answerCreate(created({ id: "run-1" }));
    vi.spyOn(runsApi, "cancelRun").mockResolvedValue(true);
    const getRun = vi.spyOn(runsApi, "getRun");
    const { errors, open } = captureStreamErrors();

    renderPage();
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    expect(await screen.findByText("editor page")).toBeInTheDocument();
    errors[0]?.(new Error("dropped"));

    expect(getRun).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("says so when the run cannot be looked up", async () => {
    vi.spyOn(runsApi, "currentRun").mockRejectedValue(new runsApi.RunsApiError("down"));

    renderPage();

    expect(await screen.findByRole("status")).toHaveTextContent(/could not/i);
  });

  it("says so when a plan cannot be started", async () => {
    startFresh(new runsApi.RunsApiError("down"));

    expect(await screen.findByRole("status")).toHaveTextContent(/could not start/i);
  });

  it("says so when an apply cannot be started, and offers Apply again", async () => {
    const { handles } = startFresh(created({ id: "run-1" }), new runsApi.RunsApiError("down"));
    const user = userEvent.setup();

    fire(
      await firstStream(handles),
      1,
      plannedEvent(plan([stage({ stage: "render", will_run: true, reason: "changed" })]), "fp-1"),
      phaseEvent("ready"),
    );
    await user.click(await screen.findByRole("button", { name: "Apply" }));

    expect(await screen.findByRole("status")).toHaveTextContent(/could not start the apply/i);
    expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled();
    await waitFor(() => expect(runsApi.markRunSeen).toHaveBeenCalledWith("run-1"));
  });
});

describe("DeployPage: publishing new listings (opt-in)", () => {
  const CHANGED = [stage({ stage: "render", will_run: true, reason: "referenced scenes changed" })];

  function newListingPlan(stagePlans: StagePlanDTO[] = CHANGED): PlanDTO {
    return { ...plan(stagePlans), is_live: false, etsy_listing_id: null, publishable: true };
  }

  beforeEach(() => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ etsy_listing_id: null }));
  });

  it("is off by default, plans nothing when turned on, and Apply sends it", async () => {
    const { create, handles } = startFresh(
      created({ id: "plan-1" }),
      created({ id: "apply-1", kind: "apply", publish: true }),
    );

    const stream = await firstStream(handles);
    expect(create).toHaveBeenLastCalledWith({
      kind: "plan",
      scope: "listings",
      listings: ["take-a-hike"],
      publish: false,
    });
    planReady(stream, "fp-1", newListingPlan());

    const toggle = await screen.findByRole("checkbox", { name: /Publish on Etsy/ });
    expect(toggle).not.toBeChecked();

    await userEvent.click(toggle);

    expect(toggle).toBeChecked();
    expect(screen.getByText(/It goes live once every step has run/)).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
    expect(handles).toHaveLength(1);

    await userEvent.click(await screen.findByRole("button", { name: "Apply" }));

    // The reviewed fingerprint: the publish step is left out of it.
    await waitFor(() =>
      expect(create).toHaveBeenLastCalledWith({
        kind: "apply",
        scope: "listings",
        listings: ["take-a-hike"],
        expect: { "take-a-hike": "fp-1" },
        publish: true,
      }),
    );
  });

  it("lets a draft with nothing else to change be applied, to publish it", async () => {
    const { handles } = startFresh(created({ id: "plan-1" }));

    planReady(
      await firstStream(handles),
      "fp-1",
      newListingPlan([stage({ stage: "render", will_run: false })]),
    );

    expect(await screen.findByText("There is nothing to apply.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Publish on Etsy/ }));

    expect(screen.queryByText("There is nothing to apply.")).toBeNull();
    expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled();
  });

  it("is not offered for a listing already live on Etsy", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const { handles } = startFresh(created({ id: "plan-1" }));

    planReady(await firstStream(handles), "fp-1", plan(CHANGED));

    expect(await screen.findByRole("button", { name: "Apply" })).toBeEnabled();
    expect(screen.queryByRole("checkbox", { name: /Publish new listings/ })).toBeNull();
  });
});
