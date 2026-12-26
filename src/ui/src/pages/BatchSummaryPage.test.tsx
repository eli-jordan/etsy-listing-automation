import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { type FakeRuns, fakeRuns } from "../test/runs";
import { runSummary } from "../test/helpers";
import { listingSummary, fakeListings } from "../test/listings";
import { onPhone, swipeCardOpen } from "../test/touch";
import type { BatchDetail, BatchRow } from "../api/batches";
import type { ListingDetail, ListingSummary, WorkflowStep } from "../types";
import { BatchSummaryPage, POLL_MS } from "./BatchSummaryPage";
import { renderAt } from "../test/router";
import { type FakeBatches, fakeBatches } from "../test/batches";
import { refusal } from "../test/api";

let batches: FakeBatches;
beforeEach(() => {
  batches = fakeBatches();
});

function row(name: string, over: Partial<BatchRow> = {}): BatchRow {
  return {
    id: name,
    sources: [`${name}.png`],
    name,
    design: name,
    creation: "created",
    error: null,
    ai: "done",
    ai_steps: [],
    ai_error: null,
    queue_position: null,
    waiting_for_backup: false,
    proposal: null,
    stale_reasons: [],
    reviewed: false,
    reviewable: true,
    deleted: false,
    deployable: false,
    flagged: false,
    lead_picture: null,
    design_backdrop: null,
    design_version: null,
    ...over,
  };
}

/** `name`'s stock draft in four colours, as the listings list shows it. */
function drafted(name: string, over: Partial<ListingSummary> = {}): ListingSummary {
  return listingSummary({ name, design: name, colour_count: 4, ...over });
}

function steps(
  brief: WorkflowStep["state"],
  market: WorkflowStep["state"],
  seo: WorkflowStep["state"],
): WorkflowStep[] {
  return [
    { id: "brief", state: brief },
    { id: "market", state: market },
    { id: "seo", state: seo },
  ];
}

function batch(rows: BatchRow[], over: Partial<BatchDetail> = {}): BatchDetail {
  return {
    id: "b1",
    label: "heavyweight-tee · 27 Sep 11:42",
    listing_template: "heavyweight-tee",
    created_at: "2026-09-27T11:42:00",
    rows,
    concurrency: 1,
    status: "drafting",
    ...over,
  };
}

/** The `batch-summary` frame's rows, one per AI state. */
const MID_RUN = [
  row("night-hike-club", { proposal: "ready" }),
  row("after-rain-trail-2", { proposal: "stale", stale_reasons: ["brief edited since"] }),
  row("aurora-switchbacks", {
    ai: "running",
    ai_steps: steps("done", "active", "pending"),
    reviewable: false,
  }),
  row("lake-loop", { ai: "queued", queue_position: 1, reviewable: false }),
  row("pine-ridge-run", { ai: "queued", queue_position: 2, reviewable: false }),
  row("summit-coffee", {
    ai: "failed",
    ai_steps: steps("done", "failed", "pending"),
    ai_error: "Etsy market search failed: rate limit reached",
  }),
  row("trailhead-sunset", {
    creation: "failed",
    ai: null,
    error: "Couldn't write designs/trailhead-sunset.png: the disk is full. Free space, then Retry.",
    reviewable: false,
  }),
];

/** The frame's review column: one reviewed, one not, one deleted. */
const IN_REVIEW = [
  row("night-hike-club", { reviewed: true }),
  row("after-rain-trail-2", { proposal: "ready" }),
  row("old-mill-run", { ai: "cancelled", deleted: true, reviewable: false }),
];

function renderPage() {
  return renderAt("/batches/b1", {
    "/batches/:id": <BatchSummaryPage />,
    "/batches": <p>Batches page</p>,
    "/listings/deploy/:runId": <p>Deploy review page</p>,
  });
}

function rowFor(name: string): HTMLElement {
  const found = screen.getAllByText(name)[0]?.closest("tr");
  if (!found) throw new Error(`no row ${name}`);
  return found;
}

async function findRow(name: string): Promise<HTMLElement> {
  await screen.findAllByText(name);
  return rowFor(name);
}

function counts(): string {
  return document.querySelector(".bc-counts")?.textContent ?? "";
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

let runs: FakeRuns;

beforeEach(() => {
  runs = fakeRuns();
});

describe("BatchSummaryPage", () => {
  it("shows a drafted listing's status and shop section, not its AI or SEO proposal", async () => {
    batches.getBatch.mockResolvedValue(
      batch([row("night-hike-club", { proposal: "ready" }), row("lake-loop")], {
        status: "in_review",
      }),
    );
    fakeListings().listListings.mockResolvedValue([
      drafted("night-hike-club", { section: "Outdoors", status: "live" }),
      drafted("lake-loop", { section: null }),
    ]);
    renderPage();

    const headers = (await screen.findAllByRole("columnheader")).map((th) => th.textContent);
    expect(headers).toEqual(["Listing", "Status", "Shop section", "Reviewed", " "]);
    const live = within(await findRow("night-hike-club"));
    expect(await live.findByText("Outdoors")).toBeInTheDocument();
    expect(live.getAllByText("Live").length).toBeGreaterThan(0);
    expect(within(rowFor("lake-loop")).getAllByText("Draft").length).toBeGreaterThan(0);
    expect(screen.queryByText("Brief ready")).toBeNull();
    expect(screen.queryByText("Ready to review")).toBeNull();
  });

  it("moves a listing to another shop section from its dropdown", async () => {
    batches.getBatch.mockResolvedValue(
      batch([row("night-hike-club"), row("lake-loop", { creation: "failed", ai: null })], {
        status: "in_review",
      }),
    );
    fakeListings().listListings.mockResolvedValue([
      drafted("night-hike-club", { section: "Outdoors" }),
    ]);
    fakeListings().listEtsySections.mockResolvedValue({
      available: true,
      sections: [
        { id: 1, title: "Outdoors" },
        { id: 2, title: "Valentine's Day" },
      ],
    });
    const patch = fakeListings().patchListing.mockResolvedValue({
      etsy: { section: "Valentine's Day" },
      field_errors: {},
    } as unknown as ListingDetail);
    renderPage();

    const picker = await screen.findByRole("combobox", {
      name: "Shop section for night-hike-club",
    });
    await waitFor(() => expect(picker).toHaveValue("Outdoors"));
    expect(screen.getAllByRole("combobox")).toHaveLength(1);

    fireEvent.change(picker, { target: { value: "Valentine's Day" } });

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("night-hike-club", {
        etsy: { section: "Valentine's Day" },
      }),
    );
    await waitFor(() => expect(picker).toHaveValue("Valentine's Day"));
  });

  it("says when a section change was refused", async () => {
    batches.getBatch.mockResolvedValue(batch([row("night-hike-club")], { status: "in_review" }));
    fakeListings().listListings.mockResolvedValue([drafted("night-hike-club", { section: null })]);
    fakeListings().listEtsySections.mockResolvedValue({
      available: true,
      sections: [{ id: 1, title: "Outdoors" }],
    });
    fakeListings().patchListing.mockResolvedValue(refusal(422, "could not save"));
    renderPage();

    const picker = await screen.findByRole("combobox", {
      name: "Shop section for night-hike-club",
    });
    fireEvent.change(picker, { target: { value: "Outdoors" } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't change night-hike-club's section: could not save",
    );
    expect(picker).toHaveValue("");
  });

  it("shows the queue mid-run in the counts, not in the rows (UI doc §7)", async () => {
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    renderPage();

    await screen.findByRole("heading", { name: "heavyweight-tee · 27 Sep 11:42" });
    expect(counts()).toContain("2 drafted");
    expect(counts()).toContain("1 drafting");
    expect(counts()).toContain("2 queued");
    expect(counts()).toContain("2 need retry");

    const done = within(rowFor("night-hike-club"));
    expect(screen.queryByText(/in line/)).toBeNull();
    expect(screen.queryByText(/rate limit reached/)).toBeNull();
    expect(
      within(rowFor("summit-coffee")).getByRole("button", { name: "Retry" }),
    ).toBeInTheDocument();

    const uncreated = within(rowFor("trailhead-sunset"));
    expect(uncreated.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    // The name is the way into the editor; a row with no listing has none.
    expect(uncreated.queryByRole("link")).toBeNull();
    expect(done.getByRole("link", { name: "night-hike-club" })).toHaveAttribute(
      "href",
      "/listings/night-hike-club?batch=b1",
    );
  });

  it("retries one row, or every failed row at once", async () => {
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    const retryRow = batches.retryBatchRow.mockResolvedValue(
      batch(MID_RUN.map((r) => ({ ...r, ai: "queued" as const }))),
    );
    const control = batches.controlBatch.mockResolvedValue(batch(MID_RUN));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Retry 2 failed/ }));
    await waitFor(() => expect(control).toHaveBeenCalledWith("b1", "retry"));

    fireEvent.click(within(rowFor("summit-coffee")).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(retryRow).toHaveBeenCalledWith("b1", "summit-coffee"));
    await waitFor(() => expect(counts()).toContain("6 queued"));
  });

  it("cancels the batch, then offers Resume", async () => {
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    const stopped = MID_RUN.map((r) =>
      r.ai === "queued" ? { ...r, ai: "stopped" as const, queue_position: null } : r,
    ).map((r) => (r.ai === "running" ? { ...r, ai: "cancelled" as const } : r));
    const control = batches.controlBatch
      .mockResolvedValueOnce(batch(stopped))
      .mockResolvedValueOnce(batch(MID_RUN));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Cancel batch" }));

    const resume = await screen.findByRole("button", { name: "Resume" });
    expect(control).toHaveBeenCalledWith("b1", "cancel");
    expect(screen.queryByRole("button", { name: "Cancel batch" })).toBeNull();

    fireEvent.click(resume);

    expect(await screen.findByRole("button", { name: "Cancel batch" })).toBeInTheDocument();
    expect(control).toHaveBeenLastCalledWith("b1", "resume");
  });

  it("polls while a row is queued or running, and stops once none is", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const finished = batch(
      MID_RUN.map((r) => (r.creation === "created" ? { ...r, ai: "done" as const } : r)),
    );
    const load = batches.getBatch.mockResolvedValueOnce(batch(MID_RUN)).mockResolvedValue(finished);
    renderPage();
    await waitFor(() => expect(counts()).toContain("1 drafting"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    await waitFor(() => expect(counts()).toContain("6 drafted"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    });

    expect(load).toHaveBeenCalledTimes(2);
  });

  it("says a retry or a load that failed", async () => {
    batches.getBatch.mockResolvedValue(
      batch([row("a", { creation: "failed", ai: null, error: "nope" })]),
    );
    batches.retryBatchRow.mockResolvedValue(refusal(409, "Retry failed."));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Retry failed.");
  });

  it("says a batch that does not exist", async () => {
    batches.getBatch.mockResolvedValue(refusal(404, "No such batch."));
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("No such batch.");
  });

  it("shows a row a deploy cancelled, offers its own Retry and no Resume", async () => {
    const deployed = IN_REVIEW.map((r) =>
      r.name === "after-rain-trail-2" ? { ...r, ai: "cancelled_by_deploy" as const } : r,
    );
    batches.getBatch.mockResolvedValue(batch(deployed, { status: "in_review" }));
    const retryRow = batches.retryBatchRow.mockResolvedValue(
      batch(deployed.map((r) => (r.ai === "cancelled_by_deploy" ? { ...r, ai: "queued" } : r))),
    );
    renderPage();

    await screen.findAllByText("after-rain-trail-2");
    const cancelled = within(rowFor("after-rain-trail-2"));
    expect(counts()).toContain("1 cancelled for deploy");
    expect(counts()).toContain("0 need retry");
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();

    fireEvent.click(cancelled.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(retryRow).toHaveBeenCalledWith("b1", "after-rain-trail-2"));
    await waitFor(() => expect(counts()).toContain("1 queued"));
  });

  it("marks a row reviewed and back, and counts the reviewed listings", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { status: "in_review" }));
    const reviewed = IN_REVIEW.map((r) =>
      r.name === "after-rain-trail-2" ? { ...r, reviewed: true } : r,
    );
    const mark = batches.setReviewed
      .mockResolvedValueOnce(batch(reviewed, { status: "complete" }))
      .mockResolvedValueOnce(batch(IN_REVIEW, { status: "in_review" }));
    renderPage();

    await waitFor(() => expect(counts()).toContain("1 of 2 reviewed"));
    fireEvent.click(
      within(rowFor("after-rain-trail-2")).getByRole("button", { name: "Mark reviewed" }),
    );

    await waitFor(() => expect(counts()).toContain("2 of 2 reviewed"));
    expect(mark).toHaveBeenCalledWith("b1", "after-rain-trail-2", true);
    const undo = within(rowFor("after-rain-trail-2")).getByRole("button", { name: /Reviewed/ });
    expect(undo).toHaveAttribute("title", "Mark needs review");
    fireEvent.click(undo);

    await waitFor(() => expect(counts()).toContain("1 of 2 reviewed"));
    expect(mark).toHaveBeenLastCalledWith("b1", "after-rain-trail-2", false);
  });

  it("says Flagged beside Mark reviewed on a listing a flag holds back", async () => {
    batches.getBatch.mockResolvedValue(
      batch([row("night-hike-club", { flagged: true }), row("lake-loop")]),
    );
    renderPage();

    await screen.findAllByText("night-hike-club");
    const flagged = within(rowFor("night-hike-club"));
    expect(flagged.getByText("Flagged")).toBeInTheDocument();
    expect(flagged.getByRole("button", { name: "Mark reviewed" })).toBeInTheDocument();
    expect(within(rowFor("lake-loop")).queryByText("Flagged")).toBeNull();
  });

  it("offers Reviewed only on rows the seller can review (UI doc §7)", async () => {
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    renderPage();

    await screen.findAllByText("night-hike-club");
    for (const name of ["aurora-switchbacks", "lake-loop", "trailhead-sunset"]) {
      expect(within(rowFor(name)).queryByRole("button", { name: /reviewed/i })).toBeNull();
    }
    expect(
      within(rowFor("summit-coffee")).getByRole("button", { name: "Mark reviewed" }),
    ).toBeInTheDocument();
  });

  it("strikes a deleted listing's row through, with nothing to open", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { status: "in_review" }));
    renderPage();

    await screen.findByText("old-mill-run");
    const deleted = within(rowFor("old-mill-run"));
    expect(screen.getByText("old-mill-run").closest("s")).not.toBeNull();
    expect(deleted.queryByRole("link")).toBeNull();
    expect(counts()).toContain("1 deleted");
  });

  it("shows a never-created row's kept upload as its thumbnail", async () => {
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    renderPage();

    await screen.findByText("trailhead-sunset");
    const thumb = rowFor("trailhead-sunset").querySelector("img");
    expect(thumb).toHaveAttribute("src", "/api/files/batches/b1/trailhead-sunset?thumbnail=1");
  });

  it("renames the batch by double-clicking its label", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW));
    const rename = batches.renameBatch.mockResolvedValue(
      batch(IN_REVIEW, { label: "Autumn trail drop" }),
    );
    renderPage();

    fireEvent.doubleClick(
      await screen.findByRole("heading", { name: "heavyweight-tee · 27 Sep 11:42" }),
    );
    expect(screen.queryByText(/double-click/i)).toBeNull();
    const field = screen.getByRole("textbox", { name: "Batch label" });
    fireEvent.change(field, { target: { value: "Autumn trail drop" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(await screen.findByRole("heading", { name: "Autumn trail drop" })).toBeInTheDocument();
    expect(rename).toHaveBeenCalledWith("b1", "Autumn trail drop");
  });

  it("leads back to the Batches page from its breadcrumb (spec, Routes and navigation)", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW));
    renderPage();

    expect(await screen.findByRole("link", { name: "Batches" })).toHaveAttribute(
      "href",
      "/batches",
    );
  });

  it("deletes the batch record after saying what stays, then returns to Batches", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW));
    const remove = batches.deleteBatch;
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Delete batch record" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/keeps every listing, design, brief and proposal/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete record" }));

    expect(await screen.findByText("Batches page")).toBeInTheDocument();
    expect(remove).toHaveBeenCalledWith("b1");
  });
});

describe("BatchSummaryPage, a created listing's name", () => {
  it("reveals the Listings table's hover card, and has no separate Open", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { status: "in_review" }));
    const summary = drafted("night-hike-club", {
      design: "designs/night-hike-club.png",
      gestures: ["delete"],
    });
    fakeListings().listListings.mockResolvedValue([summary]);
    renderPage();

    const row = await waitFor(() => rowFor("night-hike-club"));
    expect(await within(row).findByText("comfort-colors-1717")).toBeInTheDocument();
    expect(within(row).getByText("4 colours")).toBeInTheDocument();
    expect(within(row).queryByRole("link", { name: "Open" })).toBeNull();
  });

  it("asks for the hover cards' summaries once, not on every poll", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    batches.getBatch.mockResolvedValue(batch(MID_RUN));
    const summaries = fakeListings().listListings.mockResolvedValue([]);
    renderPage();
    await waitFor(() => expect(counts()).toContain("1 drafting"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    });

    expect(batches.getBatch).toHaveBeenCalledTimes(4);
    expect(summaries).toHaveBeenCalledTimes(1);
  });

  it("keeps the names as plain links when the summaries will not load", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { status: "in_review" }));
    const summaries = fakeListings().listListings.mockResolvedValue(refusal(422, "500"));
    renderPage();

    const row = await waitFor(() => rowFor("night-hike-club"));
    await waitFor(() => expect(summaries).toHaveBeenCalled());
    expect(within(row).getByRole("link", { name: "night-hike-club" })).toBeInTheDocument();
    expect(within(row).queryByText("comfort-colors-1717")).toBeNull();
  });

  it("deploys the batch's reviewed rows with changes, on the shared review page", async () => {
    batches.getBatch.mockResolvedValue(
      batch(
        [
          row("night-hike-club", { reviewed: true, deployable: true }),
          row("after-rain-trail-2", { reviewed: true }),
          row("lake-loop"),
        ],
        { status: "in_review" },
      ),
    );
    const create = runs.create.mockResolvedValue(
      runSummary({ id: "plan-1", scope: "batch", batch_id: "b1" }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Deploy reviewed (1)" }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        kind: "plan",
        scope: "batch",
        batch_id: "b1",
        publish: false,
      }),
    );
    expect(await screen.findByText("Deploy review page")).toBeInTheDocument();
  });

  it("offers the way back to this batch's deploy while it runs", async () => {
    batches.getBatch.mockResolvedValue(
      batch([row("night-hike-club", { reviewed: true })], { status: "in_review" }),
    );
    runs.latest.mockResolvedValue(
      runSummary({ id: "plan-1", scope: "batch", batch_id: "b1", phase: "planning" }),
    );
    renderPage();

    expect(await screen.findByRole("button", { name: "Deploy reviewed (0)" })).toBeDisabled();
    fireEvent.click(await screen.findByRole("button", { name: /View batch progress/ }));
    expect(await screen.findByText("Deploy review page")).toBeInTheDocument();
  });
});

describe("BatchSummaryPage, the review", () => {
  const review = () => screen.queryByRole("link", { name: /^Review/ });
  const deploy = () => screen.getByRole("button", { name: /^Deploy reviewed/ });

  async function withRows(...rows: BatchRow[]) {
    batches.getBatch.mockResolvedValue(batch(rows, { status: "in_review" }));
    renderPage();
    await screen.findByRole("table");
  }

  it("opens from the page's first button, which says how many listings are left", async () => {
    await withRows(
      row("night-hike-club", { reviewed: true, deployable: true }),
      row("lake-loop"),
      row("after-rain-trail-2", { flagged: true }),
      row("pine-ridge-run", { ai: "queued", reviewable: false }),
    );
    expect(review()).toHaveTextContent("Review 2 listings");
    expect(review()).toHaveAttribute("href", "/batches/b1/review");
    expect(review()).toHaveClass("btn-primary");
    expect(deploy()).toHaveClass("btn-secondary");
  });

  it("counts one listing as one", async () => {
    await withRows(row("lake-loop"));
    expect(review()).toHaveTextContent("Review 1 listing");
  });

  it("steps back for the deploy once none is left", async () => {
    await withRows(row("night-hike-club", { reviewed: true, deployable: true }));
    expect(review()).toHaveTextContent(/^Review$/);
    expect(review()).toHaveClass("btn-secondary");
    expect(deploy()).toHaveClass("btn-primary");
  });

  it("isn't offered while there is nothing to review", async () => {
    await withRows(row("pine-ridge-run", { ai: "queued", reviewable: false }));
    expect(review()).toBeNull();
    expect(deploy()).toHaveClass("btn-primary");
  });

  it("opens at the flagged image from a listing's chip", async () => {
    await withRows(row("night-hike-club", { flagged: true }));
    expect(screen.getByRole("link", { name: "Flagged" })).toHaveAttribute(
      "href",
      "/batches/b1/review/night-hike-club?flagged=1",
    );
  });
});

describe("BatchSummaryPage, adding designs", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens the upload bound to this batch when no add is unfinished", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { pending_add: null }));
    renderPage();

    expect(await screen.findByRole("link", { name: "+ Add designs" })).toHaveAttribute(
      "href",
      "/batches/b1/add",
    );
    expect(screen.queryByText(/Add designs in progress/)).toBeNull();
  });

  it("says an add is in progress, and Continue and Add designs reopen it", async () => {
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { pending_add: "s9" }));
    renderPage();

    expect(await screen.findByRole("link", { name: "+ Add designs" })).toHaveAttribute(
      "href",
      "/batches/staging/s9",
    );
    expect(screen.getByText("Add designs in progress")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute(
      "href",
      "/batches/staging/s9",
    );
  });

  it("keeps Add designs on a phone, in the pinned ⋯", async () => {
    onPhone();
    batches.getBatch.mockResolvedValue(batch(IN_REVIEW, { pending_add: null }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
    expect(screen.getByRole("link", { name: "Add designs" })).toHaveAttribute(
      "href",
      "/batches/b1/add",
    );
  });
});

describe("BatchSummaryPage on a phone", () => {
  beforeEach(() => onPhone());

  async function loadedOnPhone(rows: BatchRow[], listings: ListingSummary[] = []) {
    batches.getBatch.mockResolvedValue(batch(rows, { status: "in_review" }));
    fakeListings().listListings.mockResolvedValue(listings);
    renderPage();
    return screen.findByRole("list", { name: "Listings in this batch" });
  }

  function cardFor(list: HTMLElement, name: string): HTMLElement {
    const found = within(list).getByText(name).closest("li");
    if (found === null) throw new Error(`no card ${name}`);
    return found;
  }

  it("shows one card per listing with its review state, and no Created line", async () => {
    const list = await loadedOnPhone(IN_REVIEW);

    expect(within(cardFor(list, "night-hike-club")).getByText("Reviewed")).toBeInTheDocument();
    expect(
      within(cardFor(list, "after-rain-trail-2")).getByText("Needs review"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Created /)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says Flagged on the card of a listing a flag holds back", async () => {
    const list = await loadedOnPhone([row("night-hike-club", { flagged: true }), row("lake-loop")]);

    expect(within(cardFor(list, "night-hike-club")).getByText("Flagged")).toBeInTheDocument();
    expect(within(cardFor(list, "lake-loop")).queryByText("Flagged")).toBeNull();
  });

  it("opens the review from the first button under its name, which leaves Deploy the second", async () => {
    await loadedOnPhone([row("night-hike-club", { flagged: true }), row("lake-loop")]);
    const review = screen.getByRole("link", { name: "Review 2 listings" });
    expect(review).toHaveAttribute("href", "/batches/b1/review");
    expect(review).toHaveClass("btn-primary");
    expect(screen.getByRole("button", { name: /^Deploy reviewed/ })).toHaveClass("btn-secondary");
  });

  it("leaves the first place to Deploy once every listing is reviewed", async () => {
    await loadedOnPhone([row("night-hike-club", { reviewed: true, deployable: true })]);
    expect(screen.getByRole("link", { name: "Review" })).toHaveClass("btn-secondary");
    expect(screen.getByRole("button", { name: /^Deploy reviewed/ })).toHaveClass("btn-primary");
  });

  it("offers no review while nothing can be reviewed", async () => {
    await loadedOnPhone([row("pine-ridge-run", { ai: "queued", reviewable: false })]);
    expect(screen.queryByRole("link", { name: /^Review/ })).toBeNull();
  });

  it("opens the review at the flagged image from a card's chip", async () => {
    const list = await loadedOnPhone([row("night-hike-club", { flagged: true })]);
    const chip = within(cardFor(list, "night-hike-club")).getByRole("link", { name: "Flagged" });
    expect(chip).toHaveAttribute("href", "/batches/b1/review/night-hike-club?flagged=1");
  });

  it("fans out each listing's first image from lead_picture without fetching listing detail, plain when layers can't be drawn", async () => {
    await loadedOnPhone([
      row("night-hike-club", {
        lead_picture: {
          entry: { id: "lead", template: "flat-lay-01", colour: "black" },
          versions: { scene: "bare-1", layered: "drawn-1" },
        },
      }),
    ]);

    const cover = await waitFor(() => {
      const found = document.querySelector<HTMLImageElement>('img[src*="scene-preview"]');
      if (found === null) throw new Error("no cover yet");
      return found;
    });
    const layered =
      "/api/listings/night-hike-club/scene-preview" +
      "?template=flat-lay-01&colour=black&scale=tile&v=drawn-1&entry=lead&layers=1";
    expect(cover).toHaveAttribute("src", layered);
    expect(cover).toHaveAttribute("loading", "eager");
    expect(fakeListings().getListing).not.toHaveBeenCalled();

    fireEvent.error(cover);
    expect(cover).toHaveAttribute("src", layered.replace("&layers=1", ""));
  });

  it("falls back to the design preview only when the listing has no gallery image", async () => {
    await loadedOnPhone([row("night-hike-club", { lead_picture: null })]);

    const fallback = document.querySelector<HTMLImageElement>('img[src*="/api/files/designs/"]');
    expect(fallback).not.toBeNull();
    expect(fallback).toHaveAttribute("src", "/api/files/designs/shop/night-hike-club?preview=1");
    expect(fakeListings().getListing).not.toHaveBeenCalled();
  });

  it("approves a listing from its card's swipe", async () => {
    batches.setReviewed.mockResolvedValue(batch(IN_REVIEW));
    const list = await loadedOnPhone(IN_REVIEW);

    swipeCardOpen(cardFor(list, "after-rain-trail-2"));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(batches.setReviewed).toHaveBeenCalledWith("b1", "after-rain-trail-2", true),
    );
  });

  it("asks before deleting a listing from its card's swipe", async () => {
    const list = await loadedOnPhone(IN_REVIEW, [drafted("after-rain-trail-2")]);

    swipeCardOpen(cardFor(list, "after-rain-trail-2"));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Delete/ }));

    await waitFor(() =>
      expect(fakeListings().deleteListing).toHaveBeenCalledWith("after-rain-trail-2"),
    );
  });

  it("moves every listing to one shop section, showing Mixed while they differ", async () => {
    fakeListings().listEtsySections.mockResolvedValue({
      available: true,
      sections: [
        { id: 1, title: "Outdoors" },
        { id: 2, title: "Valentine's Day" },
      ],
    });
    batches.setSection.mockResolvedValue(batch(IN_REVIEW));
    await loadedOnPhone(IN_REVIEW, [
      drafted("night-hike-club", { section: "Outdoors" }),
      drafted("after-rain-trail-2", { section: null }),
    ]);

    const picker = await screen.findByRole("combobox", {
      name: "Shop section for every listing in this batch",
    });
    await waitFor(() => expect(picker).toHaveValue(" mixed"));
    expect(screen.getAllByRole("combobox")).toHaveLength(1);

    fireEvent.change(picker, { target: { value: "Outdoors" } });
    await waitFor(() => expect(batches.setSection).toHaveBeenCalledWith("b1", "Outdoors"));
  });

  it("renders batch card thumbnails eagerly with versioned immutable URLs and immediate backdrop", async () => {
    const list = await loadedOnPhone([
      row("night-hike-club", { design_backdrop: "light", design_version: "ver1" }),
    ]);
    const card = cardFor(list, "night-hike-club");
    const img = card.querySelector("img");
    expect(img).toHaveAttribute(
      "src",
      "/api/files/designs/shop/night-hike-club?thumbnail=1&v=ver1",
    );
    expect(img).toHaveAttribute("loading", "eager");
    expect(img).toHaveAttribute("decoding", "sync");
    expect(img?.parentElement?.className).toContain("bg-[#f1ede6]");
  });
});
