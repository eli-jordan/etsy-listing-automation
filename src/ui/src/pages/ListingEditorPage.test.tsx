import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation, useNavigate } from "react-router-dom";
import * as batchesApi from "../api/batches";
import { fakeCalibrator } from "../test/calibrator";
import { delivered, fakeApi, refusal } from "../test/api";
import { fakeSamples } from "../test/samples";
import { briefEvent, type FakeAiRuns, fakeAiRuns, stepEvent } from "../test/aiRuns";
import type { DesignMap, Issue, ListingDetail, ListingSummary, TemplateSummary } from "../types";
import { ListingEditorPage } from "./ListingEditorPage";
import { listingDetail as detail, fakeListings } from "../test/listings";
import { assetsChanged } from "../layers/editor/assetVersion";
import { AUTOSAVE_DEBOUNCE_MS } from "../hooks/writeLoop";
import { controlledClock } from "../test/clock";
import { type Deferred, deferred, must } from "../test/helpers";
import { onPhone } from "../test/touch";
import { renderAt } from "../test/router";
import { mockSeoReadiness } from "../test/editor";
import { type FakeBatches, fakeBatches } from "../test/batches";
import { reviewQuery } from "../api/batchReview";
import type { BatchReview } from "../api/batches";
import { queryClient } from "../shell/query";
import { OVER_REVIEW } from "./editor/wayBack";
import { image, review, reviewListing } from "../test/review";

let batches: FakeBatches;
beforeEach(() => {
  batches = fakeBatches();
});

type User = ReturnType<typeof userEvent.setup>;

function NewTemplateProbe() {
  return <p>new listing template from {useLocation().search}</p>;
}

function openAt(path: string) {
  return renderAt(path, {
    "/listings": <p>listings page</p>,
    "/listings/new": <ListingEditorPage />,
    "/listings/:name": <ListingEditorPage />,
    "/listings/:name/images/:entryId": <ListingEditorPage />,
    "/listings/:name/:section": <ListingEditorPage />,
    "/listing-templates/new": <NewTemplateProbe />,
    "/batches/:id": <p>batch summary</p>,
    "/batches/:id/review/:row?": <ReviewProbe />,
  });
}

/** The review, saying where in it the address leads. */
function ReviewProbe() {
  const { pathname, search } = useLocation();
  return <p>review at {pathname + search}</p>;
}

function listed(over: Partial<ListingDetail> = {}) {
  return fakeListings().getListing.mockResolvedValue(detail(over));
}

/** `take-a-hike` with `over`, opened at `path` and loaded. */
async function openListing(over: Partial<ListingDetail> = {}, path = "/listings/take-a-hike") {
  listed(over);
  const view = openAt(path);
  await screen.findByRole("heading", { name: "take-a-hike" });
  return view;
}

function designs(...names: string[]) {
  fakeListings().listListingDesigns.mockResolvedValue(
    names.map((name) => ({ name, file: `designs/${name}.png` })),
  );
}

function garmentColours(colors: Record<string, "dark" | "light">) {
  fakeListings().listGarmentProfiles.mockResolvedValue([
    {
      name: "comfort-colors-1717",
      sizes: ["S"],
      colors,
      color_hex: {},
      preview_template: "flat-lay-01",
    },
  ]);
}

function issue(
  severity: Issue["severity"],
  tab: Issue["tab"],
  message: string,
  where = "Title",
): Issue {
  return { severity, tab, where, message };
}

/** Opens the design picker from `button` and picks the design named like `pick`. */
async function pickDesign(user: User, button: RegExp, pick = /cosmic-cat/) {
  await user.click(await screen.findByRole("button", { name: button }));
  await user.click(await screen.findByRole("button", { name: pick }));
}

const tabLabels = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".tabs .line-tab")).map((t) => t.textContent);

const colorPrintsCard = (container: HTMLElement) =>
  waitFor(() => {
    const el = container.querySelector(".color-prints");
    if (el === null) throw new Error("no card yet");
    return el as HTMLElement;
  });

const confirmDialog = (name: string) =>
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

/** Runs `body` with the phone layout on. */
async function onAPhone(body: () => Promise<void>) {
  onPhone();
  try {
    await body();
  } finally {
    vi.unstubAllGlobals();
  }
}

let runs: FakeAiRuns;

beforeEach(() => {
  runs = fakeAiRuns();
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  fakeListings().listGarmentProfiles.mockResolvedValue([]);
  fakeListings().listListingDesigns.mockResolvedValue([]);
  // The editor asks these as soon as a saved listing has a design, brief or
  // not. A fixture that never opens Listing Details still mounts the hook.
  fakeListings().getWorkspace.mockResolvedValue({
    shop_name: "Pine & Thread",
    storage_id: "workspace-1",
  });
  mockSeoReadiness({
    ready: false,
    has_design: true,
    batch_pending: false,
    deploying: false,
  });
  batches.getListingBatch.mockResolvedValue(null);
});

afterEach(() => vi.restoreAllMocks());

const TEE: TemplateSummary = {
  name: "tee",
  kind: "colour-matrix",
  colours: ["black", "moss", "ivory"],
  photos: [],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
  width: 480,
  height: 576,
};

const MEMBER = {
  batch_id: "b1",
  label: "heavyweight-tee · 27 Sep 11:42",
  row_id: "r1",
  reviewed: false,
  reviewable: true,
};

function inBatch(member: Partial<typeof MEMBER> = {}) {
  batches.getListingBatch.mockResolvedValue({ ...MEMBER, ...member });
}

describe("ListingEditorPage", () => {
  describe("the tabs' catalogs", () => {
    const CATALOGS = [
      "/api/templates",
      "/api/garment-profiles",
      "/api/listing-designs",
      "/api/listings/take-a-hike/batch",
    ];
    const asked = () => CATALOGS.filter((path) => fakeApi().sent("GET", path).length > 0);

    it("are asked for while the listing itself is still loading", async () => {
      fakeListings().getListing.mockReturnValue(deferred<ListingDetail>().promise);
      openAt("/listings/take-a-hike");
      await waitFor(() => expect(asked()).toEqual(CATALOGS));
    });

    it("are not asked for while the image editor opens over the page", async () => {
      fakeListings().getListing.mockReturnValue(deferred<ListingDetail>().promise);
      openAt("/listings/take-a-hike/images/flat-lay-01-black");
      await waitFor(() =>
        expect(fakeApi().sent("GET", "/api/listings/take-a-hike")).toHaveLength(1),
      );
      await delivered();
      expect(asked()).toEqual([]);
    });
  });

  it("opens the unsaved listing template from a saved listing, with no dialog (UI doc §1)", async () => {
    await openListing();

    fireEvent.click(screen.getByRole("button", { name: "Create listing template" }));

    expect(
      await screen.findByText("new listing template from ?from_listing=take-a-hike"),
    ).toBeInTheDocument();
  });

  describe("with an edit the server will not write", () => {
    const REASON = "media position 1 must be an image";

    async function editRefused() {
      fakeListings().patchListing.mockResolvedValue(detail({ field_errors: { __root__: REASON } }));
      fireEvent.click(await screen.findByText("Listing Details"));
      fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Refused" } });
    }

    it.each([
      ["make a template from the file without it", "Create listing template", /new listing tem/],
      ["go back to the batch without it", "Back to batch", /batch summary/],
    ])("stays on the listing rather than %s", async (_, button, elsewhere) => {
      inBatch();
      await openListing({}, "/listings/take-a-hike?batch=b1");
      await editRefused();

      fireEvent.click(await screen.findByRole("button", { name: button }));

      expect(await screen.findByText(`Not saved — ${REASON}`)).toBeInTheDocument();
      expect(screen.queryByText(elsewhere)).toBeNull();
    });

    it("still deletes: the edit is going with the listing", async () => {
      const del = fakeListings().deleteListing.mockResolvedValue(null);
      await openListing({ gestures: ["delete"] });
      await editRefused();

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      confirmDialog("Delete");

      expect(await screen.findByText("listings page")).toBeInTheDocument();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });
  });

  describe("opened from a batch (UI doc §8)", () => {
    beforeEach(() => inBatch());

    it("goes back to the batch it was opened from, in place of the breadcrumb", async () => {
      await openListing({}, "/listings/take-a-hike?batch=b1");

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
      const row = (reviewed: boolean) => ({ id: "r1", reviewed }) as unknown as batchesApi.BatchRow;
      const mark = batches.setReviewed
        .mockResolvedValueOnce({ rows: [row(true)] } as batchesApi.BatchDetail)
        .mockResolvedValueOnce({ rows: [row(false)] } as batchesApi.BatchDetail);
      await openListing({}, "/listings/take-a-hike?batch=b1");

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
      await openListing();

      await screen.findByRole("button", { name: "Mark reviewed" });
      expect(screen.queryByRole("button", { name: /Back to batch/ })).toBeNull();
    });

    it("holds Mark reviewed back while the batch is still drafting the listing", async () => {
      inBatch({ reviewable: false });
      await openListing({}, "/listings/take-a-hike?batch=b1");

      expect(await screen.findByRole("button", { name: "Mark reviewed" })).toBeDisabled();
    });

    it("goes back to the batch, not Listings, after deleting a draft", async () => {
      const del = fakeListings().deleteListing.mockResolvedValue(null);
      await openListing({ gestures: ["delete"] }, "/listings/take-a-hike?batch=b1");

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      confirmDialog("Delete");

      expect(await screen.findByText("batch summary")).toBeInTheDocument();
      expect(screen.queryByText("listings page")).toBeNull();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });

    it("pins Mark reviewed beside Deploy on a phone, not behind ⋯", () =>
      onAPhone(async () => {
        const { container } = await openListing({}, "/listings/take-a-hike?batch=b1");

        const mark = await screen.findByRole("button", { name: "Mark reviewed" });
        expect(mark.closest("[aria-label='Listing actions']")).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "More actions" }));
        const sheet = within(
          must(container.ownerDocument.querySelector<HTMLElement>(".head-more__list")),
        );
        expect(sheet.getByRole("button", { name: "Create listing template" })).toBeVisible();
        expect(sheet.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
      }));
  });

  describe("opened from the review of a batch", () => {
    beforeEach(() => inBatch());

    const AT = "/listings/take-a-hike?review=b1%2Fr1&image=tee-black";
    const LISTING = /^review at \/batches\/b1\/review\/r1\?image=tee-black$/;
    const back = () => screen.findByRole("link", { name: "Back to review" });

    it("goes back to the same listing with the same image, in place of the breadcrumb", async () => {
      await openListing({}, AT);
      expect(screen.queryByText("Listings")).toBeNull();
      fireEvent.click(await back());
      expect(await screen.findByText(LISTING)).toBeInTheDocument();
    });

    it.each([
      ["the last screen", "?review=b1%2Fr1&end=1", "/batches/b1/review/end"],
      ["the listing it names no image of", "?review=b1%2Fr1", "/batches/b1/review/r1"],
      ["the review, when both are named", "?batch=b1&review=b1%2Fr1", "/batches/b1/review/r1"],
    ])("goes back to %s", async (_, search, to) => {
      await openListing({}, `/listings/take-a-hike${search}`);
      fireEvent.click(await back());
      expect(await screen.findByText(`review at ${to}`)).toBeInTheDocument();
    });

    it("is a step back on a phone when the review is what the editor was opened over", () =>
      onAPhone(async () => {
        const { router } = await openListing({}, "/listings/take-a-hike");
        await act(() => router.navigate("/batches/b1/review/r1?image=tee-black"));
        await act(() => router.navigate(AT, { state: OVER_REVIEW }));
        fireEvent.click(await screen.findByRole("button", { name: "Back to review" }));
        expect(await screen.findByText(LISTING)).toBeInTheDocument();
        expect(router.state.historyAction).toBe("POP");
      }));

    it.each(["b1", "b1/", "/r1", ""])("takes %j for no review at all", async (review) => {
      const search = new URLSearchParams({ review, batch: "b1" });
      await openListing({}, `/listings/take-a-hike?${search}`);
      await screen.findByRole("button", { name: "Back to batch" });
      expect(screen.queryByRole("link", { name: "Back to review" })).toBeNull();
    });

    it("never says so for a listing opened from the batch's page", async () => {
      await openListing({}, "/listings/take-a-hike?batch=b1");
      await screen.findByRole("button", { name: "Back to batch" });
      expect(screen.queryByText("Back to review")).toBeNull();
    });

    const WAYS: [string, (router: Awaited<ReturnType<typeof openListing>>["router"]) => unknown][] =
      [
        [
          "Back to review",
          () => fireEvent.click(screen.getByRole("link", { name: "Back to review" })),
        ],
        ["the browser's Back", (router) => router.navigate(-1)],
      ];

    /** The listing opened by a link of the review, so the browser's Back leads there. */
    async function openFromReview() {
      listed();
      const view = openAt("/batches/b1/review/r1?image=tee-black");
      await act(() => view.router.navigate(AT));
      await screen.findByRole("heading", { name: "take-a-hike" });
      return view;
    }

    async function editTitle() {
      fireEvent.click(await screen.findByText("Listing Details"));
      fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Mine" } });
    }

    it.each(WAYS)("%s waits for what was changed to be saved", async (_, leave) => {
      const saving = deferred<ListingDetail>();
      const { router } = await openFromReview();
      fakeListings().patchListing.mockReturnValue(saving.promise);
      await editTitle();
      await act(async () => void leave(router));
      await waitFor(() => expect(fakeListings().patchListing).toHaveBeenCalled());
      expect(screen.queryByText(LISTING)).toBeNull();
      await act(async () => saving.resolve(detail()));
      expect(await screen.findByText(LISTING)).toBeInTheDocument();
    });

    it.each(WAYS)("%s stays, with the reason, when that can't be saved", async (_, leave) => {
      const { router } = await openFromReview();
      fakeListings().patchListing.mockResolvedValue(
        detail({ field_errors: { __root__: "media position 1 must be an image" } }),
      );
      await editTitle();
      await act(async () => void leave(router));
      // In the head, and where the seller has scrolled to.
      expect(
        await screen.findAllByText("Not saved — media position 1 must be an image"),
      ).toHaveLength(2);
      expect(router.state.location.pathname).toBe("/listings/take-a-hike");
      expect(screen.queryByText(LISTING)).toBeNull();
    });

    it("goes back from a phone's image page, or stays there with the reason", () =>
      onAPhone(async () => {
        const tee = (colour: string) => ({ id: "tee-one", template: "tee", colour });
        const patch = fakeListings().patchListing;
        patch.mockResolvedValue(detail({ field_errors: { __root__: "the disk is full" } }));
        garmentColours({ black: "dark", moss: "dark" });
        fakeCalibrator().listTemplates.mockResolvedValue([{ ...TEE, colours: ["black", "moss"] }]);
        listed({ colors: ["black", "moss"], media: [tee("black")] });
        openAt("/listings/take-a-hike/images/tee-one?review=b1%2Fr1&image=tee-one");
        const page = within(await screen.findByRole("dialog", { name: "Image 1 of 1" }));

        fireEvent.click(await page.findByRole("radio", { name: "moss" }));
        fireEvent.click(page.getByRole("button", { name: "Back to review" }));
        expect(await screen.findByText("Not saved — the disk is full")).toBeInTheDocument();

        patch.mockResolvedValue(detail({ media: [tee("moss")] }));
        fireEvent.click(page.getByRole("button", { name: "Back to review" }));
        expect(
          await screen.findByText("review at /batches/b1/review/r1?image=tee-one"),
        ).toBeInTheDocument();
      }));

    describe("on one of its images", () => {
      const media = ["black", "moss", "ivory"].map((colour) => ({
        id: `tee-${colour}`,
        template: "tee",
        colour,
      }));
      const IMAGES = "/listings/take-a-hike/images?review=b1%2Fr1&image=tee-moss";
      const shown = () => document.querySelector(".preview-foot");
      beforeEach(() => {
        sessionStorage.clear();
        vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
        fakeCalibrator().listTemplates.mockResolvedValue([TEE]);
      });

      it("shows that image on the Images tab, whatever was shown there last", async () => {
        sessionStorage.setItem(
          "editor-view:listing:take-a-hike:focus",
          JSON.stringify({ kind: "template", template: "tee", colour: "ivory" }),
        );
        await openListing({ media }, IMAGES);
        await waitFor(() => expect(shown()).toHaveTextContent("tee · moss"));
      });

      it("leaves what is pointed at since alone, over other tabs and a reload", async () => {
        const { router, unmount } = await openListing({ media }, IMAGES);
        await waitFor(() => expect(shown()).toHaveTextContent("tee · moss"));
        fireEvent.click(must(document.querySelectorAll<HTMLElement>(".rtile__face")[2]));
        await waitFor(() => expect(shown()).toHaveTextContent("tee · ivory"));
        fireEvent.click(screen.getByText("Listing Details"));
        fireEvent.click(screen.getByText("Listing Images"));
        await waitFor(() => expect(shown()).toHaveTextContent("tee · ivory"));
        expect(router.state.location.search).toBe("?review=b1%2Fr1&image=tee-moss");
        unmount();
        await openListing({ media }, IMAGES);
        await waitFor(() => expect(shown()).toHaveTextContent("tee · ivory"));
      });

      it("shows the first image for one that has left the gallery", async () => {
        await openListing({ media }, IMAGES.replace("tee-moss", "gone"));
        await waitFor(() => expect(shown()).toHaveTextContent("tee · black"));
      });
    });

    it("keeps the way back when the listing is renamed", async () => {
      const { router } = await openListing({}, AT.replace("?", "/images?"));
      fakeListings().renameListing.mockResolvedValue(detail({ name: "new-name" }));
      fireEvent.click(screen.getByRole("button", { name: "Rename" }));
      const box = screen.getByRole("textbox", { name: "Listing name" });
      fireEvent.change(box, { target: { value: "new-name" } });
      fireEvent.keyDown(box, { key: "Enter" });
      await waitFor(() =>
        expect(router.state.location).toMatchObject({
          pathname: "/listings/new-name/images",
          search: "?review=b1%2Fr1&image=tee-black",
        }),
      );
      expect(await back()).toBeInTheDocument();
    });

    it("goes to the review, not to the listing that is gone, after deleting it", async () => {
      fakeListings().deleteListing.mockResolvedValue(null);
      await openListing({ gestures: ["delete"] }, AT);
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      confirmDialog("Delete");
      expect(await screen.findByText("review at /batches/b1/review")).toBeInTheDocument();
    });

    it("hands the review a title it lacked, so it doesn't ask for one again", async () => {
      const lacks = (part: "title" | "other") => ({ part, where: "Details", message: "" });
      const { queryKey } = reviewQuery("b1");
      const moth = reviewListing("moth", {
        row: "r1",
        title: "",
        blocked: [lacks("title"), lacks("other")],
      });
      queryClient.setQueryData(queryKey, review([moth]));
      await openListing({}, AT);
      fakeListings().patchListing.mockResolvedValue(
        detail({ etsy: { ...detail().etsy, title: "Mine" } }),
      );
      await editTitle();
      fireEvent.click(await back());
      expect(await screen.findByText(/^review at/)).toBeInTheDocument();
      expect(queryClient.getQueryData<BatchReview>(queryKey)?.listings[0]?.blocked).toEqual([
        lacks("other"),
      ]);
    });

    it("hands the review what it saved, so it never shows what was there before", async () => {
      const versions = (scene: string) => ({ "tee-black": { scene, layered: null } });
      const black = { id: "tee-black", template: "tee", colour: "black" };
      const media = [black];
      const photo = (id: string) => ({ ...image("photo", id), id, entry: { ...black, id } });
      const moth = reviewListing("moth", {
        row: "r1",
        name: "take-a-hike",
        images: [photo("tee-black"), photo("taken-out")],
        flags: [{ image: "tee-black", changed: false }],
        picture_versions: versions("before"),
      });
      const fern = reviewListing("fern");
      const { queryKey } = reviewQuery("b1");
      queryClient.setQueryData(queryKey, review([moth, fern]));
      await openListing({ media, picture_versions: versions("before") }, AT);
      fakeListings().patchListing.mockResolvedValue(
        detail({
          media,
          picture_versions: versions("after"),
          etsy: {
            ...detail().etsy,
            title: "Mine",
            tags: ["a new one"],
            description: { ...detail().etsy.description, lead: "Written now." },
          },
        }),
      );
      await editTitle();
      fireEvent.click(await back());
      await screen.findByText(LISTING);
      expect(queryClient.getQueryData<BatchReview>(queryKey)?.listings).toEqual([
        {
          ...moth,
          title: "Mine",
          lead: "Written now.",
          tags: ["a new one"],
          images: [photo("tee-black")],
          flags: [{ image: "tee-black", changed: true }],
          picture_versions: versions("after"),
        },
        fern,
      ]);
    });
  });

  it("offers neither batch action for a listing no batch made", async () => {
    await openListing();

    await screen.findByRole("button", { name: "Create listing template" });
    expect(screen.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to batch/ })).toBeNull();
  });

  it("offers no actions before the listing exists", async () => {
    fakeListings().getListingDraft.mockResolvedValue(detail({ name: "" }));
    openAt("/listings/new");

    await screen.findByLabelText("Listing name");
    expect(screen.queryByRole("button", { name: "Create listing template" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Actions" })).toBeNull();
  });

  describe("lifecycle actions", () => {
    it("offers exactly the gestures the server serves", async () => {
      await openListing({
        status: "inactive",
        etsy_listing_id: 555,
        gestures: ["retire", "renew"],
      });

      await screen.findByRole("button", { name: "Retire" });
      expect(screen.getByRole("button", { name: "Renew" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /deletion|^Delete$/ })).toBeNull();
    });

    it("offers none the server does not serve", async () => {
      await openListing();

      for (const name of ["Delete", "Retire", "Un-retire", "Cancel", "Renew"]) {
        expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
      }
    });

    it("deletes a never-pushed listing after asking, and leaves for Listings", async () => {
      const del = fakeListings().deleteListing.mockResolvedValue(null);
      await openListing({ gestures: ["delete"] });

      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      expect(screen.getByText("Are you sure you want to delete take-a-hike?")).toBeInTheDocument();
      confirmDialog("Delete");

      expect(await screen.findByText("listings page")).toBeInTheDocument();
      expect(del).toHaveBeenCalledWith("take-a-hike");
    });

    it("marks a pushed listing for deletion and offers the undo in place", async () => {
      fakeListings().deleteListing.mockResolvedValue({
        status: "pending-delete",
        gestures: ["cancel"],
      } as unknown as ListingSummary);
      await openListing({ printify_product_id: "p1", gestures: ["delete"] });

      fireEvent.click(await screen.findByRole("button", { name: "Mark for deletion" }));
      confirmDialog("Mark for deletion");

      expect(await screen.findByRole("button", { name: "Undo mark for deletion" })).toBeVisible();
      expect(screen.getByText("Pending delete")).toBeInTheDocument();
    });

    it("keeps the delete confirmation on screen after the phone's ⋯ sheet closes", () =>
      onAPhone(async () => {
        await openListing({ printify_product_id: "p1", gestures: ["delete"] });

        fireEvent.click(await screen.findByRole("button", { name: "More actions" }));
        fireEvent.click(screen.getByRole("button", { name: "Mark for deletion" }));

        const confirm = await screen.findByRole("dialog", { name: /deletion/i });
        expect(confirm.closest("[hidden]")).toBeNull();
      }));

    it("sends a retire as an edit to lifecycle, straight away", async () => {
      const patch = fakeListings().patchListing.mockResolvedValue(
        detail({ status: "pending-retire", etsy_listing_id: 555, gestures: ["un-retire"] }),
      );
      await openListing({ status: "live", etsy_listing_id: 555, gestures: ["retire"] });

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

  it("loads the listing and shows its name, defaulting to the Variants tab, and switches tabs", async () => {
    await openListing();
    expect(screen.getByLabelText("Garment profile")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Listing Details"));
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.queryByLabelText("Plan")).not.toBeInTheDocument();
  });

  it("opens on the tab a section's address names (phone listing editor, plan P3)", async () => {
    await openListing({}, "/listings/take-a-hike/pricing");

    expect(screen.getByRole("tab", { name: "Pricing" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByLabelText("Plan")).toBeInTheDocument();
  });

  it("shows the listing at a Design address, on the tab it was on", async () => {
    await openListing({}, "/listings/take-a-hike/design");

    expect(screen.getByRole("tab", { name: "Variants" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows pricing on its own tab, immediately after Variants, and a stock listing no more", async () => {
    fakeListings().listPricingPlans.mockResolvedValue([]);
    const { container } = await openListing({
      resolved_prices: [{ size: "S", amount: "349 NOK" }],
    });

    expect(tabLabels(container)).toEqual([
      "Variants",
      "Pricing",
      "Listing Images",
      "Listing Details",
    ]);
    expect(container.querySelector(".page-head .tag-accent")).toBeNull();

    fireEvent.click(screen.getByText("Pricing"));
    expect(screen.getByLabelText("Plan")).toBeInTheDocument();
    expect(screen.getByLabelText("Price for size S")).toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
  });

  it("flushes a pending edit when switching tabs", async () => {
    const patchSpy = fakeListings().patchListing.mockResolvedValue(detail());
    await openListing();

    fireEvent.click(screen.getByText("Listing Details"));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Take A Hike Tee" } });

    fireEvent.click(screen.getByText("Variants"));
    await waitFor(() =>
      expect(patchSpy).toHaveBeenCalledWith("take-a-hike", { etsy: { title: "Take A Hike Tee" } }),
    );
  });

  it.each([
    [
      "a block and a warning",
      [issue("block", "details", "still <generate>"), issue("warn", "details", "no tags", "Tags")],
      /1 to fix before deploying/,
    ],
    /* Reporting only the blocks left a one-item summary sitting above three issues, two of
       which it never mentioned. */
    [
      "warnings alongside the blocks",
      [
        issue("block", "details", "still <generate>"),
        issue("warn", "details", "no tags", "Tags"),
        issue("warn", "images", "ivory uncovered", "Swatches"),
      ],
      "1 to fix before deploying · 2 other warnings",
    ],
    [
      "warnings alone when nothing blocks",
      [issue("warn", "details", "no tags", "Tags")],
      "1 warning",
    ],
    [
      "several blocking problems",
      [issue("block", "details", "a"), issue("block", "images", "b", "Media")],
      "2 to fix before deploying",
    ],
  ])("summarises %s in the issues banner", async (_, issues, summary) => {
    listed({ issues });
    openAt("/listings/take-a-hike");

    expect(await screen.findByText(summary)).toBeInTheDocument();
    expect(screen.getByText(must(issues[0]).message)).toBeInTheDocument();
  });

  it("presents deploy blockers as warnings, marked in words", async () => {
    /* None of these stops the save -- naming the listing wrote it -- so an
       error's red circle told a seller their work was refused. A blocker
       wears the warning icon like everything else, and says what it stops
       on its own row, so the difference from plain advice is not colour. */
    const { container } = await openListing({
      issues: [issue("block", "details", "no title"), issue("warn", "details", "no tags", "Tags")],
    });

    expect(container.querySelector(".issue--block")).toBeNull();
    expect(container.querySelectorAll(".issue--warn")).toHaveLength(2);
    expect(screen.getAllByText("Prevents deploying")).toHaveLength(1);
  });

  it("removes a template position no stage can show from its banner row", async () => {
    /* Interactions, *Position outside the limits*: a key naming a template
       not in `media:` has no stage to fix it on, so its row removes it. */
    type Corner = { x: number; y: number };
    const box: [Corner, Corner, Corner, Corner] = [
      { x: 10, y: 20 },
      { x: 110, y: 20 },
      { x: 110, y: 220 },
      { x: 10, y: 220 },
    ];
    const outside = (key: string, message: string) =>
      issue("block", "images", `take-a-hike: ${key} ${message}`, key);
    listed({
      template_positions: { "old-scene": { bounding_box: box }, kept: { bounding_box: box } },
      issues: [
        outside("template_positions.old-scene", "names a template that is not in media"),
        outside("template_positions.kept", "has rotation 18°; the limit is ±15°"),
      ],
    });
    const patchSpy = fakeListings().patchListing.mockResolvedValue(detail());
    openAt("/listings/take-a-hike");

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

  it("keeps a video's audio note out of the editor's global issues banner", async () => {
    /* The plan may mention Etsy stripping audio, and ImagesTab can show the
       note beside the focused clip. It is not an editor-wide warning. */
    const audio = issue("info", "images", "sound is stripped", "Clip");
    listed({ issues: [issue("warn", "details", "no tags", "Tags"), audio] });
    const first = openAt("/listings/take-a-hike");

    await screen.findByText("1 warning");
    expect(screen.queryByText("sound is stripped")).not.toBeInTheDocument();
    first.unmount();

    // With the audio note alone, there is no banner at all.
    const { container } = await openListing({ issues: [audio] });
    expect(container.querySelector(".issues")).toBeNull();
  });

  it("jumps to the tab that owns an issue when Fix is clicked", async () => {
    await openListing({ issues: [issue("block", "details", "still <generate>")] });
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fix: still <generate>" }));

    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });

  it("says «Below» rather than «Fix» for an issue on the tab already open", async () => {
    await openListing({ issues: [issue("block", "variants", "no colours", "Colours")] });

    expect(await screen.findByText("Below")).toBeInTheDocument();
  });

  it("shows a warning-coloured badge on the tab that owns an issue", async () => {
    const { container } = await openListing({
      issues: [issue("block", "images", "no media", "Listing Images")],
    });
    const imagesTabButton = Array.from(container.querySelectorAll(".line-tab")).find((el) =>
      el.textContent?.startsWith("Listing Images"),
    ) as HTMLElement;
    // The tab only says there is something to look at, and none of it stops the save.
    expect(imagesTabButton.querySelector(".tab-badge--warn")).toHaveTextContent("1");
  });

  /** A listing whose design picker offers `take-a-hike` and `cosmic-cat`, loaded. */
  async function withTwoDesigns(saved: Partial<ListingDetail> = {}) {
    const clock = controlledClock();
    designs("take-a-hike", "cosmic-cat");
    listed();
    const patchSpy = fakeListings().patchListing.mockResolvedValue(detail(saved));
    openAt("/listings/take-a-hike");
    await screen.findByText("For all shirts");
    return { ...clock, patchSpy };
  }

  it("saves a newly picked design, keeping the listing's name", async () => {
    /* A listing called something is called that on purpose. Only a draft with no name at
       all takes one from its artwork. */
    const rename = fakeListings().renameListing;
    const { user, advance, patchSpy } = await withTwoDesigns();

    await pickDesign(user, /Change design/);
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(patchSpy).toHaveBeenCalledWith("take-a-hike", {
      design: { default: "designs/cosmic-cat.png" },
    });
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "take-a-hike" })).toBeInTheDocument();
  });

  it("runs the AI chain once the picked design is saved, and fills in the brief it drafts", async () => {
    /* ADR-0003: a pick on a listing whose brief is empty arms the chain; the
       save that follows fires it. The server writes the drafted brief, so
       the field fills in without another save. */
    const { user, advance, patchSpy } = await withTwoDesigns({
      design: { default: "designs/cosmic-cat.png" },
    });

    await pickDesign(user, /Change design/);
    await advance(AUTOSAVE_DEBOUNCE_MS);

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

    fakeListings().listPricingPlans.mockResolvedValue([]);
    fakeListings().listCommonMedia.mockResolvedValue([]);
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

  it("gives a custom listing its Customisation and Buyer messages tabs, badge and Custom tag, without the design strip", async () => {
    fakeApi().on("GET", "/api/proof-models", () => []);
    const { container } = await openListing({
      kind: "custom",
      design: {},
      custom: {
        brief: "",
        style_reference: null,
        messages: {},
        questions: [],
        proofs: [{ model: "gpt-image-2" }],
        proof_mockup: null,
      },
      issues: [
        issue(
          "block",
          "customisation",
          "Style reference not found",
          "Customisation › Style reference",
        ),
      ],
    });

    expect(tabLabels(container)).toEqual([
      "Variants",
      "Pricing",
      "Listing Images",
      "Listing Details",
      "Customisation1",
      "Buyer messages",
    ]);
    expect(container.querySelector(".page-head .tag-accent")).toHaveTextContent("Custom");
    expect(container.querySelector(".design-strip")).toBeNull();
    fireEvent.click(must(container.querySelectorAll<HTMLElement>(".tabs .line-tab")[4]));
    expect(await screen.findByRole("region", { name: "Buyer questions" })).toBeInTheDocument();
  });

  describe("the design switch", () => {
    const SETUP = {
      brief: "A woodcut badge of the {subject}.",
      style_reference: null,
      messages: {},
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

    function withSamples(count: number) {
      fakeSamples().listSamples.mockResolvedValue({
        max_spend: "5",
        run: null,
        thread: null,
        samples: Array.from({ length: count }, (_, i) => ({
          id: `s${i + 1}`,
          label: `Sample ${i + 1}`,
          answers: {},
          proofs: [{ id: "v1", model: "gpt-image-2", made_at: AT, role: "candidate" as const }],
          saved_at: AT,
        })),
      });
    }

    function radio(name: string) {
      const group = screen.getByRole("radiogroup", { name: "Where the design comes from" });
      return within(group).getByRole("radio", { name });
    }

    it("reads the listing again once its samples' proofs were made again under the same ids", async () => {
      fakeApi().on("GET", "/api/proof-models", () => []);
      withSamples(1);
      const read = listed({ kind: "custom", design: {}, custom: SETUP });
      openAt("/listings/take-a-hike");
      expect(await screen.findByText("1 sample")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Pricing"));
      await waitFor(() => expect(fakeSamples().listSamples).toHaveBeenCalledTimes(2));
      expect(read).toHaveBeenCalledTimes(1);

      const page = await fakeSamples().listSamples("take-a-hike");
      if (page instanceof Response) throw new Error("no samples");
      const proofs = page.samples[0]?.proofs.map((p) => ({
        ...p,
        made_at: "2026-12-02T10:00:00Z",
      }));
      fakeSamples().listSamples.mockResolvedValue({
        ...page,
        samples: page.samples.map((sample) => ({ ...sample, proofs: proofs ?? [] })),
      });
      fireEvent.click(screen.getByText("Listing Images"));

      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    });

    it("reads the listing again once a picture file was replaced", async () => {
      const read = listed();
      openAt("/listings/take-a-hike");
      await screen.findByRole("heading", { name: "take-a-hike" });

      act(() => assetsChanged());

      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    });

    const patchAnswers = (over: Partial<ListingDetail>) =>
      fakeListings().patchListing.mockImplementation(async () => detail(over));

    it("turns a stock listing to designed per order with the default proofs", async () => {
      fakeApi().on("GET", "/api/proof-models", () => []);
      withSamples(0);
      const patch = fakeListings().patchListing.mockImplementation(async (_name, body) =>
        detail(body as Partial<ListingDetail>),
      );
      const { container } = await openListing();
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
      withSamples(3);
      const patch = patchAnswers({ kind: "stock", custom: SETUP });
      listed({ kind: "custom", design: {}, custom: SETUP });
      const { container } = openAt("/listings/take-a-hike");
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
      withSamples(0);
      const patch = patchAnswers({ kind: "stock" });
      listed({ kind: "custom", design: {}, custom: { ...SETUP, brief: "", questions: [] } });
      openAt("/listings/take-a-hike");
      expect(await screen.findByText("No samples yet")).toBeInTheDocument();

      fireEvent.click(radio("One design file"));

      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(patch).toHaveBeenCalledWith("take-a-hike", { kind: "stock" }));
    });

    it("locks the switch once the listing deployed as its kind", async () => {
      const reason = "Deployed with one design file, so it stays one.";
      await openListing({ kind_locked: true, kind_lock_reason: reason });

      expect(radio("Designed per order")).toBeDisabled();
      expect(radio("Designed per order")).toHaveAttribute("title", reason);
    });
  });

  it("opens New listing on a custom draft from ?kind=custom", async () => {
    const draft = fakeListings().getListingDraft.mockResolvedValue(
      detail({ name: "", kind: "custom", design: {} }),
    );
    openAt("/listings/new?kind=custom");
    await waitFor(() => expect(draft).toHaveBeenCalledWith("custom"));
  });

  it("opens a slot's Recent designs from the card under the Variants stage", async () => {
    /* Interactions §10: the fix for an empty slot is one click from where
       the seller notices it. */
    garmentColours({ black: "dark", ivory: "light" });
    listed({ colors: ["ivory"], design: { "on-light": null, "on-dark": "designs/x.png" } });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { container } = openAt("/listings/take-a-hike");
    const card = await colorPrintsCard(container);

    fireEvent.click(within(card).getByRole("button", { name: "Choose design for light shirts" }));

    expect(screen.getByText("Recent designs for light shirts")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalled();
  });

  it("previews a colour named in the strip's own-design line, from any tab", async () => {
    /* Interactions Part 2 §1: the names in "Also printing their own design"
       preview the colour, so the previewed colour is the shell's. */
    garmentColours({ black: "dark", moss: "dark" });
    listed({
      colors: ["black", "moss"],
      design: { default: "designs/take-a-hike.png", moss: "designs/moss.png" },
    });
    const { container } = openAt("/listings/take-a-hike");
    await screen.findByText(/Also printing their own design:/);
    fireEvent.click(screen.getByText("Listing Details"));

    fireEvent.click(screen.getByRole("button", { name: "Moss" }));

    expect(await colorPrintsCard(container)).toHaveTextContent("Moss prints moss");
    expect(screen.getByText("moss").closest(".color-row")).toHaveClass("color-row--selected");
  });

  it("saves a colour's own design through autosave without starting AI", async () => {
    /* Spec, *Representative artwork*: a colour's own design is print
       treatment, never a new listing concept. */
    garmentColours({ black: "dark", moss: "dark" });
    designs("take-a-hike", "moss-special");
    listed({ colors: ["black", "moss"] });
    const saved = { default: "designs/take-a-hike.png", moss: "designs/moss-special.png" };
    const patchSpy = fakeListings().patchListing.mockResolvedValue(
      detail({ colors: ["black", "moss"], design: saved }),
    );
    const { user, advance } = controlledClock();
    openAt("/listings/take-a-hike");

    await user.click(
      await screen.findByRole("button", { name: "Select different design for Moss" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Design for Moss" });
    await user.click(await within(dialog).findByRole("button", { name: /moss-special/ }));
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(patchSpy).toHaveBeenCalledWith("take-a-hike", { design: saved });
    // The save has landed, and anything it would have started with it.
    await act(async () => {});
    expect(runs.start).not.toHaveBeenCalled();
  });

  it("shows Draft for an unpublished listing and no open-elsewhere menu", async () => {
    await openListing({ status: "draft" });
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open in" })).not.toBeInTheDocument();
  });

  it("links a live listing at its own Etsy listing editor", async () => {
    await openListing({ status: "live", etsy_listing_id: 4572960161 });

    fireEvent.click(screen.getByRole("button", { name: "Open in" }));
    expect(screen.getByRole("menuitem", { name: /Etsy/ })).toHaveAttribute(
      "href",
      "https://www.etsy.com/your/shops/me/listing-editor/edit/4572960161",
    );
  });

  it("links a listing with only a Printify product at that product", async () => {
    await openListing({ status: "deployed", printify_product_id: "6aa332559f8d2ff30103b4c9" });

    fireEvent.click(screen.getByRole("button", { name: "Open in" }));
    expect(screen.getByRole("menuitem", { name: /Printify/ })).toHaveAttribute(
      "href",
      "https://printify.com/app/product-details/6aa332559f8d2ff30103b4c9",
    );
    expect(screen.queryByRole("menuitem", { name: /Etsy/ })).not.toBeInTheDocument();
  });

  it("goes back to the listings page when the breadcrumb is clicked", async () => {
    await openListing();

    fireEvent.click(screen.getByText("Listings"));
    await waitFor(() => expect(screen.getByText("listings page")).toBeInTheDocument());
  });

  it("reports a load failure, and keeps it up until another listing has loaded", async () => {
    const other = deferred<ListingDetail>();
    fakeListings().getListing.mockImplementation((name) =>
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
    renderAt(
      "/listings/does-not-exist",
      { "/listings/:name": <ListingEditorPage /> },
      <GoElsewhere />,
    );
    await screen.findByText("failed to load listing does-not-exist");

    fireEvent.click(screen.getByRole("button", { name: "elsewhere" }));

    expect(screen.getByText("failed to load listing does-not-exist")).toBeInTheDocument();
    await act(async () => other.resolve(detail({ name: "take-a-hike" })));
    expect(screen.queryByText("failed to load listing does-not-exist")).not.toBeInTheDocument();
  });
});

describe("ListingEditorPage at /listings/new", () => {
  const draft = (design: DesignMap = {}) =>
    detail({ name: "", garment_profile: "", design, colors: [], prices: {}, media: [] });

  /** A new draft holding `design`, whose picker offers `cosmic-cat`. */
  async function openDraft(design: DesignMap = {}) {
    fakeListings().getListingDraft.mockResolvedValue(draft(design));
    designs("cosmic-cat");
    const clock = controlledClock();
    openAt("/listings/new");
    await screen.findByLabelText("Listing name");
    return clock;
  }

  function creates(over: Partial<ListingDetail> = { name: "cosmic-cat" }) {
    return fakeListings().createListing.mockResolvedValue(detail(over));
  }

  const describesDraft = (design: DesignMap) =>
    fakeListings().describeListingDraft.mockResolvedValue(draft(design));

  /** The pick, dispatched rather than clicked: a real click elsewhere blurs the name field,
   * and blur commits the name. */
  async function pickForAllShirts() {
    fireEvent.click(screen.getByRole("button", { name: /Choose design for all shirts/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cosmic-cat/ }));
  }

  it("opens the editor itself, on a draft, saying what stands between it and a file", async () => {
    await openDraft();

    // The same editor, not a second form: the tabs are right there.
    expect(screen.getByLabelText("Garment profile")).toBeInTheDocument();
    expect(screen.getByText("Not saved — use the pencil to name this listing")).toBeInTheDocument();
  });

  it("naming it creates it and replaces the route with the real editor", async () => {
    const create = creates({ name: "my-shirt" });
    const get = listed({ name: "my-shirt" });
    await openDraft();

    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: "my-shirt" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByRole("heading", { name: "my-shirt" })).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
    // The listing rode along in the navigation: the new route mounts a fresh
    // editor, and making it re-fetch would open a window for a GET to answer
    // with a document older than the create that just landed.
    expect(get).not.toHaveBeenCalled();
  });

  it("takes its name from the design's filename when it has none", async () => {
    /* The ordinary create flow becomes "pick a design": that is what names
       the draft, and naming is what writes the file. */
    const create = creates();
    await openDraft();

    await pickForAllShirts();

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0]?.[0].name).toBe("cosmic-cat");
    // The design it was named after is in the document that created it, not
    // in a follow-up patch: `useAutosave` merges what is pending into the
    // create candidate.
    expect(create.mock.calls[0]?.[0].document).toMatchObject({
      design: { default: "designs/cosmic-cat.png" },
    });
    expect(await screen.findByRole("heading", { name: "cosmic-cat" })).toBeInTheDocument();
  });

  it("keeps the AI chain armed across the naming its design pick sets off", async () => {
    /* ADR-0003: the pick arms the chain before the draft has a name, and the
       create that names it is the save that fires it. */
    creates({ name: "cosmic-cat", design: { default: "designs/cosmic-cat.png" } });
    await openDraft();

    await pickForAllShirts();

    await waitFor(() =>
      expect(runs.start).toHaveBeenCalledWith("cosmic-cat", { draftBrief: true }),
    );
  });

  it("shows the picked name even while the listing still cannot be written", async () => {
    /* A create is refused until the document validates -- no price source,
       usually. Without this the seller picks a design, watches the name field
       stay empty, picks a pricing plan, and finds the listing suddenly called
       something nobody typed. The server answers a document it will not write
       with the empty draft back, and the reasons. */
    creates({ name: "", field_errors: { pricing_plan: "no price source" } });
    await openDraft();

    await pickForAllShirts();

    expect(await screen.findByRole("heading", { name: "cosmic-cat" })).toBeInTheDocument();
  });

  it("leaves a name the seller is part-way through typing alone", async () => {
    /* An uncommitted name is not the listing's name -- `detail.name` is still
       empty -- so the pick has to be told about the field's own text or it
       would overwrite what they were in the middle of writing. */
    const create = fakeListings().createListing;
    const described = describesDraft({ default: "designs/cosmic-cat.png" });
    const { user, advance } = await openDraft();

    await user.type(screen.getByLabelText("Listing name"), "my-shi");
    await pickForAllShirts();
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(described).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Listing name")).toHaveValue("my-shi");

    // Unmount here rather than in the shared cleanup: an edit is still pending
    // on an *unnamed* draft, so `useAutosave`'s flush-on-unmount describes it
    // -- and the shared `afterEach` has already restored the mock by then.
    cleanup();
  });

  it("keeps a name the seller already typed, even if the design is picked after", async () => {
    const create = creates({ name: "my-shirt" });
    fakeListings().patchListing.mockResolvedValue(detail({ name: "my-shirt" }));
    const { user, advance } = await openDraft();

    await user.type(screen.getByLabelText("Listing name"), "my-shirt{Enter}");
    await screen.findByRole("heading", { name: "my-shirt" });

    await pickDesign(user, /Change design for all shirts/);
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(fakeListings().patchListing).toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "my-shirt" })).toBeInTheDocument();
  });

  it("takes the name of the dark-shirt file when that becomes the representative", async () => {
    const create = creates();
    const { user, advance } = await openDraft({ "on-light": null, "on-dark": null });

    await pickDesign(user, /Choose design for dark shirts/);
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].name).toBe("cosmic-cat");
  });

  it("is not named after the dark-shirt file while the light slot holds the representative", async () => {
    const design = { "on-light": "designs/light-ink.png", "on-dark": null };
    const create = creates();
    const described = describesDraft(design);
    const { user, advance } = await openDraft(design);

    await pickDesign(user, /Choose design for dark shirts/);
    await advance(AUTOSAVE_DEBOUNCE_MS);

    expect(described).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Listing name")).toHaveValue("");
    // As in "leaves a name the seller is part-way through typing alone".
    cleanup();
  });

  it("explains a draft that cannot be started at all", async () => {
    fakeListings().getListingDraft.mockResolvedValue(refusal(422, "nope"));
    openAt("/listings/new");

    expect(await screen.findByText("could not start a new listing")).toBeInTheDocument();
  });
});

describe("ListingEditorPage's AI chain follows the representative artwork (PRD 68)", () => {
  /* Spec, *Representative artwork*; interactions Part 1 §2-§7 and Part 2
     §3: only a change to the first non-null of default, on-light, on-dark
     arms the chain. The alternate slot and a colour's own design are print
     treatment, not a new listing concept. */
  const LIGHT = "designs/light-ink.png";
  const DARK = "designs/dark-ink.png";
  const PAIR = { "on-light": LIGHT, "on-dark": DARK };
  const COSMIC = "designs/cosmic-cat.png";

  const split = async (user: User) =>
    user.click(
      await screen.findByRole("button", { name: "Use different designs on light & dark shirts" }),
    );

  function backToOne(keep: RegExp) {
    return async (user: User) => {
      await user.click(
        await screen.findByRole("button", { name: "Use one design for all shirts" }),
      );
      await user.click(screen.getByRole("radio", { name: keep }));
      await user.click(screen.getByRole("button", { name: "Use one design" }));
    };
  }

  it.each<[string, DesignMap, (user: User) => Promise<void>, boolean, DesignMap?]>([
    [
      "arms on a pick for the light slot, which holds the representative",
      PAIR,
      (user) => pickDesign(user, /Change design for light shirts/),
      true,
    ],
    [
      "does not arm on a pick for the dark slot while the light slot holds a file",
      PAIR,
      (user) => pickDesign(user, /Change design for dark shirts/),
      false,
      { "on-light": LIGHT, "on-dark": COSMIC },
    ],
    [
      "arms on a pick for the dark slot when it is the only base file",
      { "on-light": null, "on-dark": DARK },
      (user) => pickDesign(user, /Change design for dark shirts/),
      true,
    ],
    [
      "does not arm on splitting, which keeps the file in the light slot",
      { default: LIGHT },
      split,
      false,
    ],
    [
      "does not arm on splitting an empty design, which leaves both slots null",
      {},
      split,
      false,
      { "on-light": null, "on-dark": null },
    ],
    [
      "arms when going back to one design keeps the dark-shirt file",
      PAIR,
      backToOne(/dark-ink/),
      true,
    ],
    [
      "does not arm when going back to one design keeps the light-shirt file, already the representative",
      PAIR,
      backToOne(/light-ink/),
      false,
      { default: LIGHT },
    ],
  ])("%s", async (_, design, act_, arms, saved) => {
    designs("light-ink", "dark-ink", "cosmic-cat");
    listed({ design });
    const { user, advance } = controlledClock();
    const writes: Deferred<ListingDetail>[] = [];
    const patch = fakeListings().patchListing.mockImplementation(() => {
      const write = deferred<ListingDetail>();
      writes.push(write);
      return write.promise;
    });
    openAt("/listings/take-a-hike");
    await act_(user);

    // The debounce has run out, the one save it sent has landed with what it sent, and
    // whatever that save would fire has had its turn.
    await advance(AUTOSAVE_DEBOUNCE_MS);
    expect(patch).toHaveBeenCalledTimes(1);
    const body = must(patch.mock.calls[0])[1] as { design: DesignMap };
    await act(async () => must(writes[0]).resolve(detail({ design: body.design })));
    if (saved !== undefined) expect(body).toEqual({ design: saved });
    expect(runs.start).toHaveBeenCalledTimes(arms ? 1 : 0);
    if (arms) expect(runs.start).toHaveBeenCalledWith("take-a-hike", { draftBrief: true });
  });
});

describe("ListingEditorPage renaming", () => {
  async function renameTo(name: string) {
    fireEvent.doubleClick(await screen.findByRole("heading", { name: "take-a-hike" }));
    const input = screen.getByLabelText("Listing name");
    fireEvent.change(input, { target: { value: name } });
    fireEvent.keyDown(input, { key: "Enter" });
  }

  it("double-clicking the title renames the listing and follows it to the new URL", async () => {
    const rename = fakeListings().renameListing.mockResolvedValue(detail({ name: "hike-away" }));
    await openListing();

    await renameTo("hike-away");

    expect(await screen.findByRole("heading", { name: "hike-away" })).toBeInTheDocument();
    expect(rename).toHaveBeenCalledWith("take-a-hike", "hike-away");
  });

  it("a refused rename says so and leaves the listing where it was", async () => {
    fakeListings().renameListing.mockResolvedValue(refusal(409, "taken is already a listing"));
    await openListing();

    await renameTo("taken");

    expect(await screen.findByText(/already a listing called/i)).toBeInTheDocument();
    expect(screen.getByText(/already a listing called/i).closest('[role="alert"]')).not.toBeNull();
  });

  it("stays on the tab it was on after a refresh, and opens another listing on Variants", async () => {
    fakeListings().getListing.mockImplementation((name) => Promise.resolve(detail({ name })));
    const first = openAt("/listings/take-a-hike");
    fireEvent.click(await screen.findByText("Listing Images"));
    expect(await screen.findByText("Add media")).toBeInTheDocument();
    first.unmount();

    const again = openAt("/listings/take-a-hike");
    expect(await screen.findByText("Add media")).toBeInTheDocument();
    again.unmount();

    openAt("/listings/other-shirt");
    await screen.findByRole("heading", { name: "other-shirt" });
    expect(screen.queryByText("Add media")).not.toBeInTheDocument();
  });
});
