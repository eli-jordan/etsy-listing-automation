import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import * as batchesApi from "../api/batches";
import * as calibrator from "../api/calibrator";
import * as customApi from "../api/customListings";
import * as listingsApi from "../api/listings";
import * as samplesApi from "../api/samples";
import * as seoApi from "../api/seo";
import { briefEvent, type FakeAiRuns, fakeAiRuns, stepEvent } from "../test/aiRuns";
import type { DesignMap, ListingDetail } from "../types";
import { ListingEditorPage } from "./ListingEditorPage";
import { listingDetail } from "../test/listings";
import { AUTOSAVE_DEBOUNCE_MS } from "../hooks/writeLoop";
import { controlledClock } from "../test/clock";
import { type Deferred, deferred, must } from "../test/helpers";
import { onPhone } from "../test/touch";

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail(over);
}

function NewTemplateProbe() {
  return <p>new listing template from {useLocation().search}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/listings" element={<p>listings page</p>} />
        <Route path="/listings/new" element={<ListingEditorPage />} />
        <Route path="/listings/:name" element={<ListingEditorPage />} />
        <Route path="/listing-templates/new" element={<NewTemplateProbe />} />
        <Route path="/batches/:id" element={<p>batch summary</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

let runs: FakeAiRuns;

beforeEach(() => {
  runs = fakeAiRuns();
  vi.spyOn(calibrator, "listTemplates").mockResolvedValue([]);
  vi.spyOn(listingsApi, "listGarmentProfiles").mockResolvedValue([]);
  vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([]);
  // The editor asks these as soon as a saved listing has a design, brief or
  // not. A fixture that never opens Listing Details still mounts the hook.
  vi.spyOn(listingsApi, "getWorkspace").mockResolvedValue({
    shop_name: "Pine & Thread",
    storage_id: "workspace-1",
  });
  vi.spyOn(seoApi, "getSeoReadiness").mockResolvedValue({
    ready: false,
    batch_pending: false,
    deploying: false,
  });
  vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(null);
});

afterEach(() => vi.restoreAllMocks());

describe("ListingEditorPage", () => {
  it("opens the unsaved listing template from a saved listing, with no dialog (UI doc §1)", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");

    fireEvent.click(await screen.findByRole("button", { name: "Create listing template" }));

    expect(
      await screen.findByText("new listing template from ?from_listing=take-a-hike"),
    ).toBeInTheDocument();
  });

  describe("with an edit the server will not write", () => {
    const REASON = "media position 1 must be an image";

    async function editRefused() {
      vi.spyOn(listingsApi, "patchListing").mockResolvedValue(
        detail({ field_errors: { __root__: REASON } }),
      );
      fireEvent.click(await screen.findByText("Listing Details"));
      fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Refused" } });
    }

    it("stays on the listing rather than make a template from the file without it", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      renderAt("/listings/take-a-hike");
      await editRefused();

      fireEvent.click(await screen.findByRole("button", { name: "Create listing template" }));

      expect(await screen.findByText(`Not saved — ${REASON}`)).toBeInTheDocument();
      expect(screen.queryByText(/new listing template from/)).toBeNull();
    });

    it("stays on the listing rather than go back to the batch without it", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue({
        batch_id: "b1",
        label: "heavyweight-tee · 27 Sep 11:42",
        row_id: "r1",
        reviewed: false,
        reviewable: true,
      });
      renderAt("/listings/take-a-hike?batch=b1");
      await editRefused();

      fireEvent.click(await screen.findByRole("button", { name: "Back to batch" }));

      expect(await screen.findByText(`Not saved — ${REASON}`)).toBeInTheDocument();
      expect(screen.queryByText("batch summary")).toBeNull();
    });

    it("still deletes: the edit is going with the listing", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ gestures: ["delete"] }));
      const del = vi.spyOn(listingsApi, "deleteListing").mockResolvedValue(null);
      renderAt("/listings/take-a-hike");
      await editRefused();

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));

      expect(await screen.findByText("listings page")).toBeInTheDocument();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });
  });

  describe("opened from a batch (UI doc §8)", () => {
    const MEMBER = {
      batch_id: "b1",
      label: "heavyweight-tee · 27 Sep 11:42",
      row_id: "r1",
      reviewed: false,
      reviewable: true,
    };

    it("goes back to the batch it was opened from, in place of the breadcrumb", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(MEMBER);
      renderAt("/listings/take-a-hike?batch=b1");

      const back = await screen.findByRole("button", { name: "Back to batch" });
      // Named in its tooltip, so the identity row keeps its room.
      await waitFor(() =>
        expect(back).toHaveAttribute("title", "Back to batch heavyweight-tee · 27 Sep 11:42"),
      );
      expect(screen.queryByText("Listings")).toBeNull();
      fireEvent.click(back);

      expect(await screen.findByText("batch summary")).toBeInTheDocument();
    });

    it("marks the listing reviewed, and back, on the batch's row", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(MEMBER);
      const row = (reviewed: boolean) => ({ id: "r1", reviewed }) as unknown as batchesApi.BatchRow;
      const mark = vi
        .spyOn(batchesApi, "setReviewed")
        .mockResolvedValueOnce({ rows: [row(true)] } as batchesApi.BatchDetail)
        .mockResolvedValueOnce({ rows: [row(false)] } as batchesApi.BatchDetail);
      renderAt("/listings/take-a-hike?batch=b1");

      fireEvent.click(await screen.findByRole("button", { name: "Mark reviewed" }));

      const reviewed = await screen.findByRole("button", { name: "Reviewed" });
      expect(reviewed).toHaveAttribute("aria-pressed", "true");
      expect(reviewed).toHaveAttribute("title", "Mark needs review");
      expect(mark).toHaveBeenCalledWith("b1", "r1", true);
      fireEvent.click(reviewed);

      expect(await screen.findByRole("button", { name: "Mark reviewed" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(mark).toHaveBeenLastCalledWith("b1", "r1", false);
    });

    it("offers Mark reviewed from anywhere, but Back to batch only from the batch", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(MEMBER);
      renderAt("/listings/take-a-hike");

      await screen.findByRole("button", { name: "Mark reviewed" });
      expect(screen.queryByRole("button", { name: /Back to batch/ })).toBeNull();
    });

    it("holds Mark reviewed back while the batch is still drafting the listing", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue({ ...MEMBER, reviewable: false });
      renderAt("/listings/take-a-hike?batch=b1");

      expect(await screen.findByRole("button", { name: "Mark reviewed" })).toBeDisabled();
    });

    it("goes back to the batch, not Listings, after deleting a draft", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ gestures: ["delete"] }));
      vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(MEMBER);
      const del = vi.spyOn(listingsApi, "deleteListing").mockResolvedValue(null);
      renderAt("/listings/take-a-hike?batch=b1");

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));

      expect(await screen.findByText("batch summary")).toBeInTheDocument();
      expect(screen.queryByText("listings page")).toBeNull();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });

    it("puts Mark reviewed beside Deploy on a phone, not behind ⋯", async () => {
      onPhone();
      try {
        vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
        vi.spyOn(batchesApi, "getListingBatch").mockResolvedValue(MEMBER);
        const { container } = renderAt("/listings/take-a-hike?batch=b1");

        const mark = await screen.findByRole("button", { name: "Mark reviewed" });
        expect(mark.closest(".page-head__actions")).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "More actions" }));
        const sheet = within(
          must(container.ownerDocument.querySelector<HTMLElement>(".head-more__list")),
        );
        expect(sheet.getByRole("button", { name: "Create listing template" })).toBeVisible();
        expect(sheet.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("offers neither for a listing no batch made", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      renderAt("/listings/take-a-hike");

      await screen.findByRole("button", { name: "Create listing template" });
      expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Back to batch/ })).toBeNull();
    });
  });

  it("offers no actions before the listing exists", async () => {
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(detail({ name: "" }));
    renderAt("/listings/new");

    await screen.findByLabelText("Listing name");
    expect(screen.queryByRole("button", { name: "Create listing template" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Actions" })).toBeNull();
  });

  describe("lifecycle actions", () => {
    it("offers exactly the gestures the server serves", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ status: "inactive", etsy_listing_id: 555, gestures: ["retire", "renew"] }),
      );
      renderAt("/listings/take-a-hike");

      await screen.findByRole("button", { name: "Retire" });
      expect(screen.getByRole("button", { name: "Renew" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /deletion|^Delete$/ })).toBeNull();
    });

    it("deletes a never-pushed listing after asking, and leaves for Listings", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ gestures: ["delete"] }));
      const del = vi.spyOn(listingsApi, "deleteListing").mockResolvedValue(null);
      renderAt("/listings/take-a-hike");

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      expect(screen.getByText("Are you sure you want to delete take-a-hike?")).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));

      expect(await screen.findByText("listings page")).toBeInTheDocument();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });

    it("marks a pushed listing for deletion and offers the undo in place", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ printify_product_id: "p1", gestures: ["delete"] }),
      );
      vi.spyOn(listingsApi, "deleteListing").mockResolvedValue({
        status: "pending-delete",
        gestures: ["cancel"],
      } as unknown as Awaited<ReturnType<typeof listingsApi.deleteListing>>);
      renderAt("/listings/take-a-hike");

      fireEvent.click(await screen.findByRole("button", { name: "Mark for deletion" }));
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", { name: "Mark for deletion" }),
      );

      expect(await screen.findByRole("button", { name: "Undo mark for deletion" })).toBeVisible();
      expect(screen.getByText("Pending delete")).toBeInTheDocument();
    });

    it("keeps the delete confirmation on screen after the phone's ⋯ sheet closes", async () => {
      onPhone();
      try {
        vi.spyOn(listingsApi, "getListing").mockResolvedValue(
          detail({ printify_product_id: "p1", gestures: ["delete"] }),
        );
        renderAt("/listings/take-a-hike");

        fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
        fireEvent.click(screen.getByRole("button", { name: "Mark for deletion" }));

        const confirm = await screen.findByRole("dialog", { name: /deletion/i });
        expect(confirm.closest("[hidden]")).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("sends a retire as an edit to lifecycle, straight away", async () => {
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ status: "live", etsy_listing_id: 555, gestures: ["retire"] }),
      );
      const patch = vi
        .spyOn(listingsApi, "patchListing")
        .mockResolvedValue(
          detail({ status: "pending-retire", etsy_listing_id: 555, gestures: ["un-retire"] }),
        );
      renderAt("/listings/take-a-hike");

      fireEvent.click(await screen.findByRole("button", { name: "Retire" }));

      await waitFor(() =>
        expect(patch).toHaveBeenCalledWith(
          "take-a-hike",
          expect.objectContaining({ lifecycle: "retired" }),
        ),
      );
      expect(await screen.findByRole("button", { name: "Un-retire" })).toBeInTheDocument();
    });
  });

  it("loads the listing and shows its name, defaulting to the Variants tab", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "take-a-hike" })).toBeInTheDocument(),
    );
    expect(screen.getByLabelText("Garment profile")).toBeInTheDocument();
  });

  it("switches tabs", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    fireEvent.click(screen.getByText("Listing Details"));
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.queryByLabelText("Plan")).not.toBeInTheDocument();
  });

  it("shows pricing on its own tab, immediately after Variants", async () => {
    vi.spyOn(listingsApi, "listPricingPlans").mockResolvedValue([]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({ resolved_prices: [{ size: "S", amount: "349 NOK" }] }),
    );
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    const labels = [...container.querySelectorAll(".tabs .seg-opt")].map((el) =>
      el.textContent?.replace(/\d+/g, "").trim(),
    );
    expect(labels).toEqual(["Variants", "Pricing", "Listing Images", "Listing Details"]);

    fireEvent.click(screen.getByText("Pricing"));
    expect(screen.getByLabelText("Plan")).toBeInTheDocument();
    expect(screen.getByLabelText("Price for size S")).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("flushes a pending edit when switching tabs", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const patchSpy = vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    fireEvent.click(screen.getByText("Listing Details"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Take A Hike Tee" } });

    fireEvent.click(screen.getByText("Variants"));
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith("take-a-hike", { etsy: { title: "Take A Hike Tee" } }),
    );
  });

  it("shows the issues banner with a block/warn count", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "details", where: "Title", message: "still <generate>" },
          { severity: "warn", tab: "details", where: "Tags", message: "no tags" },
        ],
      }),
    );
    renderAt("/listings/take-a-hike");
    await screen.findByText(/1 to fix before deploying/);
    expect(screen.getByText("still <generate>")).toBeInTheDocument();
  });

  it("presents deploy blockers as warnings, marked in words", async () => {
    /* None of these stops the save -- naming the listing wrote it -- so an
       error's red circle told a seller their work was refused. A blocker
       wears the warning icon like everything else, and says what it stops
       on its own row, so the difference from plain advice is not colour. */
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "details", where: "Title", message: "no title" },
          { severity: "warn", tab: "details", where: "Tags", message: "no tags" },
        ],
      }),
    );
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByText("no title");

    expect(container.querySelector(".issue--block")).toBeNull();
    expect(container.querySelectorAll(".issue--warn")).toHaveLength(2);
    expect(screen.getAllByText("Prevents deploying")).toHaveLength(1);
  });

  it("removes a template position no stage can show from its banner row", async () => {
    /* Interactions, *Position outside the limits*: a key naming a template
       not in `media:` has no stage to fix it on, so its row removes it. */
    const box = [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 220 },
      { x: 10, y: 220 },
    ] as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ];
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        template_positions: { "old-scene": { bounding_box: box }, kept: { bounding_box: box } },
        issues: [
          {
            severity: "block",
            tab: "images",
            where: "template_positions.old-scene",
            message:
              "take-a-hike: template_positions.old-scene names a template that is not in media",
          },
          {
            severity: "block",
            tab: "images",
            where: "template_positions.kept",
            message: "take-a-hike: template_positions.kept has rotation 18°; the limit is ±15°",
          },
        ],
      }),
    );
    const patchSpy = vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");

    const remove = await screen.findByRole("button", {
      name: "Remove template_positions.old-scene",
    });
    expect(
      screen.queryByRole("button", { name: "Remove template_positions.kept" }),
    ).not.toBeInTheDocument();
    fireEvent.click(remove);

    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith("take-a-hike", {
        template_positions: { kept: { bounding_box: box } },
      }),
    );
  });

  it("counts warnings in the summary alongside the blocks", async () => {
    /* Reporting only the blocks left a one-item summary sitting above three
       issues, two of which it never mentioned. */
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "details", where: "Title", message: "still <generate>" },
          { severity: "warn", tab: "details", where: "Tags", message: "no tags" },
          { severity: "warn", tab: "images", where: "Swatches", message: "ivory uncovered" },
        ],
      }),
    );
    renderAt("/listings/take-a-hike");

    expect(
      await screen.findByText("1 to fix before deploying · 2 other warnings"),
    ).toBeInTheDocument();
  });

  it("summarises warnings alone when nothing blocks", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [{ severity: "warn", tab: "details", where: "Tags", message: "no tags" }],
      }),
    );
    renderAt("/listings/take-a-hike");

    expect(await screen.findByText("1 warning")).toBeInTheDocument();
  });

  it("does not show a video's audio note in the editor's global issues banner", async () => {
    /* The plan may mention Etsy stripping audio, and ImagesTab can show the
       note beside the focused clip. It is not an editor-wide warning. */
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "warn", tab: "details", where: "Tags", message: "no tags" },
          { severity: "info", tab: "images", where: "Clip", message: "sound is stripped" },
        ],
      }),
    );
    renderAt("/listings/take-a-hike");

    await screen.findByText("1 warning");
    expect(screen.queryByText("sound is stripped")).not.toBeInTheDocument();
  });

  it("omits the global issues banner when audio is the only note", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [{ severity: "info", tab: "images", where: "Clip", message: "sound is stripped" }],
      }),
    );
    const { container } = renderAt("/listings/take-a-hike");

    await screen.findByRole("heading", { name: "take-a-hike" });
    expect(container.querySelector(".issues")).toBeNull();
  });

  it("pluralises blocking problems", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "details", where: "Title", message: "a" },
          { severity: "block", tab: "images", where: "Media", message: "b" },
        ],
      }),
    );
    renderAt("/listings/take-a-hike");

    expect(await screen.findByText("2 to fix before deploying")).toBeInTheDocument();
  });

  it("jumps to the tab that owns an issue when Fix is clicked", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "details", where: "Title", message: "still <generate>" },
        ],
      }),
    );
    renderAt("/listings/take-a-hike");
    await screen.findByText("still <generate>");
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fix: still <generate>" }));

    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });

  it("says «Below» rather than «Fix» for an issue on the tab already open", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [{ severity: "block", tab: "variants", where: "Colours", message: "no colours" }],
      }),
    );
    renderAt("/listings/take-a-hike");

    expect(await screen.findByText("Below")).toBeInTheDocument();
  });

  it("carries the design strip above the tabs, where both tabs can see it", async () => {
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");

    expect(await screen.findByText("For all shirts")).toBeInTheDocument();
    expect(screen.getByText("Prints on every colour you sell")).toBeInTheDocument();
  });

  it("saves a newly picked design", async () => {
    const clock = controlledClock();
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const patchSpy = vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByText("For all shirts");

    await clock.user.click(screen.getByRole("button", { name: /Change design/ }));
    await clock.user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(patchSpy).toHaveBeenCalledWith("take-a-hike", {
      design: { default: "designs/cosmic-cat.png" },
    });
  });

  it("runs the AI chain once the picked design is saved, and fills in the brief it drafts", async () => {
    const clock = controlledClock();
    /* ADR-0003: a pick on a listing whose brief is empty arms the chain; the
       save that follows fires it. The server writes the drafted brief, so
       the field fills in without another save. */
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const patchSpy = vi
      .spyOn(listingsApi, "patchListing")
      .mockResolvedValue(detail({ design: { default: "designs/cosmic-cat.png" } }));
    renderAt("/listings/take-a-hike");
    await screen.findByText("For all shirts");

    await clock.user.click(screen.getByRole("button", { name: /Change design/ }));
    await clock.user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(runs.start).toHaveBeenCalledWith("take-a-hike", { draftBrief: true });
    await waitFor(() => expect(runs.streams).toHaveLength(1));
    runs.emit(stepEvent("brief", "active", "Reading cosmic-cat.png"));
    expect(screen.getByText("Drafting brief…")).toBeInTheDocument();
    // Still on Variants: the details tab is unmounted, and the notice has to
    // be up anyway, at the moment the run starts. It is portaled to the
    // document, so leaving Variants does not take it with the tab.
    const notice = "AI Mode is writing a title, tags and a description from this design.";
    expect(screen.queryByLabelText("Brief")).not.toBeInTheDocument();
    const toast = screen.getByText(notice).closest(".ai-auto-toast");
    expect(toast?.parentElement).toBe(document.body);
    expect(document.querySelector(".editor .ai-auto-toast")).toBeNull();

    vi.spyOn(listingsApi, "listPricingPlans").mockResolvedValue([]);
    vi.spyOn(listingsApi, "listCommonMedia").mockResolvedValue([]);
    for (const tab of ["Pricing", "Listing Images", "Listing Details"]) {
      fireEvent.click(screen.getByText(tab));
      expect(screen.getByText(notice)).toBeInTheDocument();
      expect(screen.getByText(notice).closest(".details-tab")).toBeNull();
    }

    fireEvent.click(screen.getByText("Listing Details"));
    runs.emit(briefEvent("A cat in a spacesuit."), stepEvent("brief", "done"));

    expect(screen.getByLabelText("Brief")).toHaveValue("A cat in a spacesuit.");
    expect(patchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not rename a listing that already has a name when its design changes", async () => {
    const clock = controlledClock();
    /* A listing called something is called that on purpose. Only a draft
       with no name at all takes one from its artwork. */
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail());
    const rename = vi.spyOn(listingsApi, "renameListing");
    renderAt("/listings/take-a-hike");
    await screen.findByText("For all shirts");

    await clock.user.click(screen.getByRole("button", { name: /Change design/ }));
    await clock.user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(listingsApi.patchListing).toHaveBeenCalled();
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "take-a-hike" })).toBeInTheDocument();
  });

  it("shows the listing's path on disk in the auto-save chip's card, with Copy", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderAt("/listings/take-a-hike");

    fireEvent.click(await screen.findByRole("button", { name: /^Saved / }));
    expect(screen.getByText("listings/take-a-hike/listing.yaml")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("listings/take-a-hike/listing.yaml");
  });

  it("gives a custom listing its Customisation tab, badge and Custom tag, without the design strip", async () => {
    vi.spyOn(customApi, "listProofModels").mockResolvedValue([]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        kind: "custom",
        design: {},
        custom: {
          brief: "",
          style_reference: null,
          questions: [],
          proofs: [{ model: "gpt-image-2" }],
          proof_mockup: null,
        },
        issues: [
          {
            severity: "block",
            tab: "customisation",
            where: "Customisation › Style reference",
            message: "Style reference not found",
          },
        ],
      }),
    );
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    const tabs = Array.from(container.querySelectorAll(".tabs .seg-opt"));
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Variants",
      "Pricing",
      "Listing Images",
      "Listing Details",
      "Customisation1",
    ]);
    expect(container.querySelector(".page-head .tag-accent")).toHaveTextContent("Custom");
    expect(container.querySelector(".design-strip")).toBeNull();
    fireEvent.click(tabs[4] as HTMLElement);
    expect(await screen.findByRole("region", { name: "Buyer questions" })).toBeInTheDocument();
  });

  it("keeps a stock listing's four tabs", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });
    expect(container.querySelectorAll(".tabs .seg-opt")).toHaveLength(4);
    expect(container.querySelector(".page-head .tag-accent")).toBeNull();
  });

  describe("the design switch", () => {
    const SETUP = {
      brief: "A woodcut badge of the {subject}.",
      style_reference: null,
      questions: [
        {
          id: "photo",
          type: "photo" as const,
          label: "Photo",
          fills: "subject",
          options: [],
          required: true,
        },
      ],
      proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
      proof_mockup: null,
    };
    const AT = "2026-12-01T10:00:00Z";

    function samplesPage(count: number) {
      return {
        max_spend: "5",
        run: null,
        session: null,
        samples: Array.from({ length: count }, (_, i) => ({
          id: `s${i + 1}`,
          label: `Sample ${i + 1}`,
          answers: {},
          proofs: [{ id: "v1", model: "gpt-image-2", made_at: AT, role: "candidate" as const }],
          saved_at: AT,
        })),
      };
    }

    function radio(name: string) {
      const group = screen.getByRole("radiogroup", { name: "Where the design comes from" });
      return within(group).getByRole("radio", { name });
    }

    function tabLabels(container: HTMLElement) {
      return Array.from(container.querySelectorAll(".tabs .seg-opt")).map((t) => t.textContent);
    }

    it("turns a stock listing to designed per order with the default proofs", async () => {
      vi.spyOn(customApi, "listProofModels").mockResolvedValue([]);
      vi.spyOn(samplesApi, "listSamples").mockResolvedValue(samplesPage(0));
      const patch = vi
        .spyOn(listingsApi, "patchListing")
        .mockImplementation(async (_name, body) => detail(body as Partial<ListingDetail>));
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
      const { container } = renderAt("/listings/take-a-hike");
      await screen.findByRole("heading", { name: "take-a-hike" });
      expect(container.querySelector(".design-strip")).not.toBeNull();

      fireEvent.click(radio("Designed per order"));

      await waitFor(() =>
        expect(patch).toHaveBeenCalledWith("take-a-hike", {
          kind: "custom",
          custom: expect.objectContaining({
            proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
          }),
        }),
      );
      expect(tabLabels(container)).toContain("Customisation");
      expect(container.querySelector(".design-strip")).toBeNull();
      fireEvent.click(await screen.findByRole("button", { name: "Set up in Customisation" }));
      expect(await screen.findByRole("region", { name: "Buyer questions" })).toBeInTheDocument();
    });

    it("asks before printing one design file again, and keeps the setup", async () => {
      vi.spyOn(samplesApi, "listSamples").mockResolvedValue(samplesPage(3));
      const patch = vi
        .spyOn(listingsApi, "patchListing")
        .mockImplementation(async () => detail({ kind: "stock", custom: SETUP }));
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ kind: "custom", design: {}, custom: SETUP }),
      );
      const { container } = renderAt("/listings/take-a-hike");
      expect(await screen.findByText("3 samples")).toBeInTheDocument();

      fireEvent.click(radio("One design file"));
      const dialog = screen.getByRole("dialog", { name: "Print one design file instead?" });
      expect(dialog).toHaveTextContent(
        "The style, the 1 buyer question and the 3 samples stay with the listing, unused",
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(patch).not.toHaveBeenCalled();

      fireEvent.click(radio("One design file"));
      fireEvent.click(screen.getByRole("button", { name: "Use one design file" }));

      await waitFor(() => expect(patch).toHaveBeenCalledWith("take-a-hike", { kind: "stock" }));
      await waitFor(() => expect(tabLabels(container)).not.toContain("Customisation"));
    });

    it("prints one design file again without asking when nothing was set up", async () => {
      vi.spyOn(samplesApi, "listSamples").mockResolvedValue(samplesPage(0));
      const patch = vi
        .spyOn(listingsApi, "patchListing")
        .mockImplementation(async () => detail({ kind: "stock" }));
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ kind: "custom", design: {}, custom: { ...SETUP, brief: "", questions: [] } }),
      );
      renderAt("/listings/take-a-hike");
      expect(await screen.findByText("No samples yet")).toBeInTheDocument();

      fireEvent.click(radio("One design file"));

      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(patch).toHaveBeenCalledWith("take-a-hike", { kind: "stock" }));
    });

    it("locks the switch once the listing deployed as its kind", async () => {
      const reason = "Deployed with one design file, so it stays one.";
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ kind_locked: true, kind_lock_reason: reason }),
      );
      renderAt("/listings/take-a-hike");
      await screen.findByRole("heading", { name: "take-a-hike" });

      expect(radio("Designed per order")).toBeDisabled();
      expect(screen.getByText(reason)).toBeInTheDocument();
    });

    it("opens the Customisation tab's Add sample form from under the Variants preview", async () => {
      vi.spyOn(customApi, "listProofModels").mockResolvedValue([]);
      vi.spyOn(samplesApi, "listSamples").mockResolvedValue(samplesPage(0));
      vi.spyOn(listingsApi, "getListing").mockResolvedValue(
        detail({ kind: "custom", design: {}, custom: SETUP }),
      );
      renderAt("/listings/take-a-hike");

      fireEvent.click(await screen.findByRole("button", { name: "Add sample" }));

      expect(await screen.findByRole("button", { name: "Save sample" })).toBeInTheDocument();
    });
  });

  it("opens New listing on a custom draft from ?kind=custom", async () => {
    const draft = vi
      .spyOn(listingsApi, "getListingDraft")
      .mockResolvedValue(detail({ name: "", kind: "custom", design: {} }));
    renderAt("/listings/new?kind=custom");
    await waitFor(() => expect(draft).toHaveBeenCalledWith("custom"));
  });

  it("shows a badge on the tab that owns an issue", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        issues: [
          { severity: "block", tab: "images", where: "Listing Images", message: "no media" },
        ],
      }),
    );
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });
    const imagesTabButton = Array.from(container.querySelectorAll(".seg-opt")).find((el) =>
      el.textContent?.startsWith("Listing Images"),
    ) as HTMLElement;
    // A warning-coloured count: the tab only says there is something to look
    // at, and none of it stops the save.
    expect(imagesTabButton.querySelector(".tab-badge--warn")).toHaveTextContent("1");
  });

  it("saves an unlinked pair and a pick for one slot through autosave", async () => {
    /* Interactions Part 2 §3: every strip change is one `update(patch)` with
       the whole new map. */
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
      { name: "light-ink", file: "designs/light-ink.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const clock = controlledClock();
    const patchSpy = vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByText("For all shirts");

    await clock.user.click(
      screen.getByRole("button", { name: "Use different designs on light & dark shirts" }),
    );
    await clock.user.click(
      await screen.findByRole("button", { name: /Change design for dark shirts/ }),
    );
    await clock.user.click(await screen.findByRole("button", { name: /light-ink/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(patchSpy).toHaveBeenCalledWith("take-a-hike", {
      design: { "on-light": "designs/take-a-hike.png", "on-dark": "designs/light-ink.png" },
    });
    expect(patchSpy).toHaveBeenCalledTimes(1);
  });

  it("opens a slot's Recent designs from the card under the Variants stage", async () => {
    /* Interactions §10: the fix for an empty slot is one click from where
       the seller notices it. */
    vi.spyOn(listingsApi, "listGarmentProfiles").mockResolvedValue([
      {
        name: "comfort-colors-1717",
        sizes: ["S"],
        colors: { black: "dark", ivory: "light" },
        preview_template: "flat-lay-01",
      },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({ colors: ["ivory"], design: { "on-light": null, "on-dark": "designs/x.png" } }),
    );
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { container } = renderAt("/listings/take-a-hike");
    const card = await waitFor(() => {
      const el = container.querySelector(".color-prints");
      if (el === null) throw new Error("no card yet");
      return el as HTMLElement;
    });

    fireEvent.click(within(card).getByRole("button", { name: "Choose design for light shirts" }));

    expect(screen.getByText("Recent designs for light shirts")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalled();
  });

  it("previews a colour named in the strip's own-design line, from any tab", async () => {
    /* Interactions Part 2 §1: the names in "Also printing their own design"
       preview the colour, so the previewed colour is the shell's. */
    vi.spyOn(listingsApi, "listGarmentProfiles").mockResolvedValue([
      {
        name: "comfort-colors-1717",
        sizes: ["S"],
        colors: { black: "dark", moss: "dark" },
        preview_template: "flat-lay-01",
      },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({
        colors: ["black", "moss"],
        design: { default: "designs/take-a-hike.png", moss: "designs/moss.png" },
      }),
    );
    const { container } = renderAt("/listings/take-a-hike");
    await screen.findByText(/Also printing their own design:/);
    fireEvent.click(screen.getByText("Listing Details"));

    fireEvent.click(screen.getByRole("button", { name: "Moss" }));

    const card = await waitFor(() => {
      const el = container.querySelector(".color-prints");
      if (el === null) throw new Error("no card yet");
      return el as HTMLElement;
    });
    expect(card).toHaveTextContent("Moss prints moss");
    expect(screen.getByText("moss").closest(".color-row")).toHaveClass("color-row--selected");
  });

  it("saves a colour's own design through autosave without starting AI", async () => {
    /* Spec, *Representative artwork*: a colour's own design is print
       treatment, never a new listing concept. */
    vi.spyOn(listingsApi, "listGarmentProfiles").mockResolvedValue([
      {
        name: "comfort-colors-1717",
        sizes: ["S"],
        colors: { black: "dark", moss: "dark" },
        preview_template: "flat-lay-01",
      },
    ]);
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "take-a-hike", file: "designs/take-a-hike.png" },
      { name: "moss-special", file: "designs/moss-special.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ colors: ["black", "moss"] }));
    const patchSpy = vi.spyOn(listingsApi, "patchListing").mockResolvedValue(
      detail({
        colors: ["black", "moss"],
        design: { default: "designs/take-a-hike.png", moss: "designs/moss-special.png" },
      }),
    );
    const clock = controlledClock();
    renderAt("/listings/take-a-hike");

    await clock.user.click(
      await screen.findByRole("button", { name: "Select different design for Moss" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Design for Moss" });
    await clock.user.click(await within(dialog).findByRole("button", { name: /moss-special/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(patchSpy).toHaveBeenCalledWith("take-a-hike", {
      design: { default: "designs/take-a-hike.png", moss: "designs/moss-special.png" },
    });
    // The save has landed, and anything it would have started with it.
    await act(async () => {});
    expect(runs.start).not.toHaveBeenCalled();
  });

  it("shows Draft for an unpublished listing and no open-elsewhere menu", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ status: "draft" }));
    renderAt("/listings/take-a-hike");
    await screen.findByText("Draft");
    expect(screen.queryByRole("button", { name: "Open in" })).not.toBeInTheDocument();
  });

  it("links a live listing at its own Etsy listing editor", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({ status: "live", etsy_listing_id: 4572960161 }),
    );
    renderAt("/listings/take-a-hike");
    await screen.findByText("Live");

    fireEvent.click(screen.getByRole("button", { name: "Open in" }));
    const link = screen.getByRole("link", { name: /Etsy/ });
    expect(link).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/shops/me/listing-editor/edit/4572960161",
    );
  });

  it("links a listing with only a Printify product at that product", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(
      detail({ status: "deployed", printify_product_id: "6aa332559f8d2ff30103b4c9" }),
    );
    renderAt("/listings/take-a-hike");
    await screen.findByText("Deployed");

    fireEvent.click(screen.getByRole("button", { name: "Open in" }));
    expect(screen.getByRole("link", { name: /Printify/ })).toHaveAttribute(
      "href",
      "https://printify.com/app/product-details/6aa332559f8d2ff30103b4c9",
    );
    expect(screen.queryByRole("link", { name: /Etsy/ })).not.toBeInTheDocument();
  });

  it("goes back to the listings page when the breadcrumb is clicked", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    fireEvent.click(screen.getByText("Listings"));
    await waitFor(() => expect(screen.getByText("listings page")).toBeInTheDocument());
  });

  it("reports a load failure", async () => {
    vi.spyOn(listingsApi, "getListing").mockRejectedValue(new Error("404"));
    renderAt("/listings/does-not-exist");
    await waitFor(() =>
      expect(screen.getByText("failed to load listing does-not-exist")).toBeInTheDocument(),
    );
  });

  it("keeps a load failure up until another listing has loaded", async () => {
    const other = deferred<ListingDetail>();
    vi.spyOn(listingsApi, "getListing").mockImplementation((name) =>
      name === "does-not-exist" ? Promise.reject(new Error("404")) : other.promise,
    );
    function GoElsewhere() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate("/listings/take-a-hike")}>
          elsewhere
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={["/listings/does-not-exist"]}>
        <GoElsewhere />
        <Routes>
          <Route path="/listings/:name" element={<ListingEditorPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText("failed to load listing does-not-exist");

    fireEvent.click(screen.getByRole("button", { name: "elsewhere" }));

    expect(screen.getByText("failed to load listing does-not-exist")).toBeInTheDocument();
    await act(async () => other.resolve(detail({ name: "take-a-hike" })));
    expect(screen.queryByText("failed to load listing does-not-exist")).not.toBeInTheDocument();
  });
});

describe("ListingEditorPage at /listings/new", () => {
  const draft = () =>
    detail({ name: "", garment_profile: "", design: {}, colors: [], prices: {}, media: [] });

  it("opens the editor itself, on a draft, with the name waiting to be typed", async () => {
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    renderAt("/listings/new");

    await waitFor(() => expect(screen.getByLabelText("Listing name")).toBeInTheDocument());
    // The same editor, not a second form: the tabs are right there.
    expect(screen.getByLabelText("Garment profile")).toBeInTheDocument();
  });

  it("says what is standing between the draft and a file on disk", async () => {
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    renderAt("/listings/new");

    await waitFor(() =>
      expect(screen.getByText(/double-click the name above/i)).toBeInTheDocument(),
    );
  });

  it("naming it creates it and replaces the route with the real editor", async () => {
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    const create = vi
      .spyOn(listingsApi, "createListing")
      .mockResolvedValue(detail({ name: "my-shirt" }));
    const get = vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ name: "my-shirt" }));
    renderAt("/listings/new");

    const input = await screen.findByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "my-shirt" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "my-shirt" })).toBeInTheDocument(),
    );
    expect(create).toHaveBeenCalledTimes(1);
    // The listing rode along in the navigation: the new route mounts a fresh
    // editor, and making it re-fetch would open a window for a GET to answer
    // with a document older than the create that just landed.
    expect(get).not.toHaveBeenCalled();
  });

  it("takes its name from the design's filename when it has none", async () => {
    /* The ordinary create flow becomes "pick a design": that is what names
       the draft, and naming is what writes the file. */
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    const create = vi
      .spyOn(listingsApi, "createListing")
      .mockResolvedValue(detail({ name: "cosmic-cat" }));
    renderAt("/listings/new");
    await screen.findByLabelText("Listing name");

    fireEvent.click(screen.getByRole("button", { name: /Choose design for all shirts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].name).toBe("cosmic-cat");
    // The design it was named after is in the document that created it, not
    // in a follow-up patch: `useAutosave` merges what is pending into the
    // create candidate.
    expect(create.mock.calls[0]?.[0].document).toMatchObject({
      design: { default: "designs/cosmic-cat.png" },
    });
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "cosmic-cat" })).toBeInTheDocument(),
    );
  });

  it("keeps the AI chain armed across the naming its design pick sets off", async () => {
    /* ADR-0003: the pick arms the chain before the draft has a name, and the
       create that names it is the save that fires it. */
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(
      detail({ name: "", design: {}, media: [] }),
    );
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    vi.spyOn(listingsApi, "createListing").mockResolvedValue(
      detail({ name: "cosmic-cat", design: { default: "designs/cosmic-cat.png" } }),
    );
    renderAt("/listings/new");
    await screen.findByLabelText("Listing name");

    fireEvent.click(screen.getByRole("button", { name: /Choose design for all shirts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await waitFor(() =>
      expect(runs.start).toHaveBeenCalledWith("cosmic-cat", { draftBrief: true }),
    );
  });

  it("shows the picked name even while the listing still cannot be written", async () => {
    /* A create is refused until the document validates -- no price source,
       usually. Without this the seller picks a design, watches the name field
       stay empty, picks a pricing plan, and finds the listing suddenly called
       something nobody typed. */
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    // What the server answers for a document it will not write: the empty
    // draft back, with the reasons.
    vi.spyOn(listingsApi, "createListing").mockResolvedValue(
      detail({ name: "", field_errors: { pricing_plan: "no price source" } }),
    );
    renderAt("/listings/new");
    await screen.findByLabelText("Listing name");

    fireEvent.click(screen.getByRole("button", { name: /Choose design for all shirts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "cosmic-cat" })).toBeInTheDocument(),
    );
  });

  it("leaves a name the seller is part-way through typing alone", async () => {
    const clock = controlledClock();
    /* An uncommitted name is not the listing's name -- `detail.name` is still
       empty -- so the pick has to be told about the field's own text or it
       would overwrite what they were in the middle of writing. */
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    const create = vi.spyOn(listingsApi, "createListing");
    const describe = vi
      .spyOn(listingsApi, "describeListingDraft")
      .mockResolvedValue({ ...draft(), design: { default: "designs/cosmic-cat.png" } });
    renderAt("/listings/new");

    const input = await screen.findByLabelText("Listing name");
    await clock.user.type(input, "my-shi");

    // Dispatched, not clicked: a real click elsewhere blurs the field, and
    // blur commits the name -- the field would no longer be part-way typed.
    fireEvent.click(screen.getByRole("button", { name: /Choose design for all shirts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(describe).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Listing name")).toHaveValue("my-shi");

    // Unmount here rather than in the shared cleanup: this is the one test
    // that ends with an edit still pending on an *unnamed* draft, so
    // `useAutosave`'s flush-on-unmount describes it -- and the shared
    // `afterEach` has already restored the mock by the time that runs.
    cleanup();
  });

  it("keeps a name the seller already typed, even if the design is picked after", async () => {
    const clock = controlledClock();
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft());
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    const create = vi
      .spyOn(listingsApi, "createListing")
      .mockResolvedValue(detail({ name: "my-shirt" }));
    vi.spyOn(listingsApi, "patchListing").mockResolvedValue(detail({ name: "my-shirt" }));
    renderAt("/listings/new");

    const input = await screen.findByLabelText("Listing name");
    await clock.user.type(input, "my-shirt{Enter}");
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "my-shirt" })).toBeInTheDocument(),
    );

    await clock.user.click(screen.getByRole("button", { name: /Change design for all shirts/ }));
    await clock.user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    expect(listingsApi.patchListing).toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "my-shirt" })).toBeInTheDocument();
  });

  it("explains a draft that cannot be started at all", async () => {
    vi.spyOn(listingsApi, "getListingDraft").mockRejectedValue(new Error("nope"));
    renderAt("/listings/new");

    await waitFor(() =>
      expect(screen.getByText("could not start a new listing")).toBeInTheDocument(),
    );
  });
});

describe("ListingEditorPage's AI chain follows the representative artwork (PRD 68)", () => {
  /* Spec, *Representative artwork*; interactions Part 1 §2-§7 and Part 2
     §3: only a change to the first non-null of default, on-light, on-dark
     arms the chain. The alternate slot and a colour's own design are print
     treatment, not a new listing concept. */
  const LIGHT = "designs/light-ink.png";
  const DARK = "designs/dark-ink.png";

  function open(design: DesignMap) {
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "light-ink", file: LIGHT },
      { name: "dark-ink", file: DARK },
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail({ design }));
    const clock = controlledClock();
    const writes: Deferred<ListingDetail>[] = [];
    const patch = vi.spyOn(listingsApi, "patchListing").mockImplementation(() => {
      const write = deferred<ListingDetail>();
      writes.push(write);
      return write.promise;
    });
    renderAt("/listings/take-a-hike");

    /** The debounce has run out, the one save it sent has landed with what
     * it sent, and whatever that save would fire has had its turn. */
    async function settled() {
      await clock.advance(AUTOSAVE_DEBOUNCE_MS);
      expect(patch).toHaveBeenCalledTimes(1);
      const body = must(patch.mock.calls[0])[1] as { design: DesignMap };
      await act(async () => must(writes[0]).resolve(detail({ design: body.design })));
    }
    return { user: clock.user, patch, settled };
  }

  it("arms on a pick for the light slot, which holds the representative", async () => {
    const { user, settled } = open({ "on-light": LIGHT, "on-dark": DARK });

    await user.click(await screen.findByRole("button", { name: /Change design for light shirts/ }));
    await user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await settled();
    expect(runs.start).toHaveBeenCalledWith("take-a-hike", { draftBrief: true });
  });

  it("does not arm on a pick for the dark slot while the light slot holds a file", async () => {
    const { user, patch, settled } = open({ "on-light": LIGHT, "on-dark": DARK });

    await user.click(await screen.findByRole("button", { name: /Change design for dark shirts/ }));
    await user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await settled();
    expect(patch).toHaveBeenCalledWith("take-a-hike", {
      design: { "on-light": LIGHT, "on-dark": "designs/cosmic-cat.png" },
    });
    expect(runs.start).not.toHaveBeenCalled();
  });

  it("arms on a pick for the dark slot when it is the only base file", async () => {
    const { user, settled } = open({ "on-light": null, "on-dark": DARK });

    await user.click(await screen.findByRole("button", { name: /Change design for dark shirts/ }));
    await user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await settled();
    expect(runs.start).toHaveBeenCalledTimes(1);
  });

  it("does not arm on splitting, which keeps the file in the light slot", async () => {
    const { user, settled } = open({ default: LIGHT });

    await user.click(
      await screen.findByRole("button", { name: "Use different designs on light & dark shirts" }),
    );

    await settled();
    expect(runs.start).not.toHaveBeenCalled();
  });

  it("does not arm on splitting an empty design, which leaves both slots null", async () => {
    const { user, patch, settled } = open({});

    await user.click(
      await screen.findByRole("button", { name: "Use different designs on light & dark shirts" }),
    );

    await settled();
    expect(patch).toHaveBeenCalledWith("take-a-hike", {
      design: { "on-light": null, "on-dark": null },
    });
    expect(runs.start).not.toHaveBeenCalled();
  });

  it("arms when going back to one design keeps the dark-shirt file", async () => {
    const { user, settled } = open({ "on-light": LIGHT, "on-dark": DARK });

    await user.click(await screen.findByRole("button", { name: "Use one design for all shirts" }));
    await user.click(screen.getByRole("radio", { name: /dark-ink/ }));
    await user.click(screen.getByRole("button", { name: "Use one design" }));

    await settled();
    expect(runs.start).toHaveBeenCalledTimes(1);
  });

  it("does not arm when going back to one design keeps the light-shirt file, already the representative", async () => {
    const { user, patch, settled } = open({ "on-light": LIGHT, "on-dark": DARK });

    await user.click(await screen.findByRole("button", { name: "Use one design for all shirts" }));
    await user.click(screen.getByRole("radio", { name: /light-ink/ }));
    await user.click(screen.getByRole("button", { name: "Use one design" }));

    await settled();
    expect(patch).toHaveBeenCalledWith("take-a-hike", { design: { default: LIGHT } });
    expect(runs.start).not.toHaveBeenCalled();
  });
});

describe("ListingEditorPage names a draft after its representative artwork", () => {
  const draft = (design: DesignMap) =>
    detail({ name: "", garment_profile: "", design, colors: [], prices: {}, media: [] });

  function openDraft(design: DesignMap) {
    vi.spyOn(listingsApi, "getListingDraft").mockResolvedValue(draft(design));
    vi.spyOn(listingsApi, "listListingDesigns").mockResolvedValue([
      { name: "cosmic-cat", file: "designs/cosmic-cat.png" },
    ]);
    const create = vi
      .spyOn(listingsApi, "createListing")
      .mockResolvedValue(detail({ name: "cosmic-cat" }));
    const describe = vi.spyOn(listingsApi, "describeListingDraft").mockResolvedValue(draft(design));
    const clock = controlledClock();
    renderAt("/listings/new");
    return { user: clock.user, advance: clock.advance, create, describe };
  }

  it("takes the name of the dark-shirt file when that becomes the representative", async () => {
    const { user, advance, create } = openDraft({ "on-light": null, "on-dark": null });
    await screen.findByLabelText("Listing name");

    await user.click(screen.getByRole("button", { name: /Choose design for dark shirts/ }));
    await user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].name).toBe("cosmic-cat");
  });

  it("is not named after the dark-shirt file while the light slot holds the representative", async () => {
    const { user, advance, create, describe } = openDraft({
      "on-light": "designs/light-ink.png",
      "on-dark": null,
    });
    await screen.findByLabelText("Listing name");

    await user.click(screen.getByRole("button", { name: /Choose design for dark shirts/ }));
    await user.click(await screen.findByRole("button", { name: /cosmic-cat/ }));

    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(describe).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Listing name")).toHaveValue("");
    // As in "leaves a name the seller is part-way through typing alone": an
    // edit is still pending on an unnamed draft, so unmount before the shared
    // cleanup restores the mock its flush-on-unmount calls.
    cleanup();
  });
});

describe("ListingEditorPage renaming", () => {
  it("double-clicking the title renames the listing and follows it to the new URL", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const rename = vi
      .spyOn(listingsApi, "renameListing")
      .mockResolvedValue(detail({ name: "hike-away" }));
    renderAt("/listings/take-a-hike");

    fireEvent.doubleClick(await screen.findByRole("heading", { name: "take-a-hike" }));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "hike-away" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "hike-away" })).toBeInTheDocument(),
    );
    expect(rename).toHaveBeenCalledWith("take-a-hike", "hike-away");
  });

  it("a refused rename says so and leaves the listing where it was", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    vi.spyOn(listingsApi, "renameListing").mockRejectedValue(
      new listingsApi.ListingsApiError("409"),
    );
    renderAt("/listings/take-a-hike");

    fireEvent.doubleClick(await screen.findByRole("heading", { name: "take-a-hike" }));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "taken" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(screen.getByText(/already a listing called/i)).toBeInTheDocument());
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("has no delete or retire buttons — those live on the listings table", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    renderAt("/listings/take-a-hike");
    await screen.findByRole("heading", { name: "take-a-hike" });

    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retire" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Un-retire" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renew" })).not.toBeInTheDocument();
  });

  it("stays on the tab it was on after a refresh", async () => {
    vi.spyOn(listingsApi, "getListing").mockResolvedValue(detail());
    const first = renderAt("/listings/take-a-hike");
    fireEvent.click(await screen.findByText("Listing Images"));
    expect(await screen.findByText("Add media")).toBeInTheDocument();
    first.unmount();

    renderAt("/listings/take-a-hike");

    expect(await screen.findByText("Add media")).toBeInTheDocument();
  });

  it("opens another listing on Variants, not on the tab this one was left on", async () => {
    vi.spyOn(listingsApi, "getListing").mockImplementation((name) =>
      Promise.resolve(detail({ name })),
    );
    const first = renderAt("/listings/take-a-hike");
    fireEvent.click(await screen.findByText("Listing Images"));
    first.unmount();

    renderAt("/listings/other-shirt");

    await screen.findByRole("heading", { name: "other-shirt" });
    expect(screen.queryByText("Add media")).not.toBeInTheDocument();
  });
});
