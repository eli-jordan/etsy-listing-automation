import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi } from "../test/api";
import { fakeBatches } from "../test/batches";
import { fakeCalibrator } from "../test/calibrator";
import { mockSeoReadiness } from "../test/editor";
import { fakeListings, listingDetail } from "../test/listings";
import { onPhone } from "../test/touch";
import type { Issue, ListingDetail } from "../types";
import { ListingEditorPage } from "./ListingEditorPage";

/**
 * The listing editor on a phone (docs/features/phone-listing-editor-20261219, PR 1): the gallery
 * across the top, the round pins, and the list of sections, each opening at its own address.
 */

/** The app's listing routes (routes.tsx): the editor stays mounted across its sections. */
function openAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/listings", element: <p>listings page</p> },
      {
        path: "/listings/:name",
        element: <ListingEditorPage />,
        children: [
          { path: "images/:entryId", element: null },
          { path: ":section", element: null },
        ],
      },
      { path: "/listings/:name/deploy", element: <p>deploy view</p> },
      { path: "/listing-templates/new", element: <p>new listing template</p> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function openListing(over: Partial<ListingDetail> = {}, path = "/listings/take-a-hike") {
  fakeListings().getListing.mockResolvedValue(listingDetail(over));
  const router = openAt(path);
  await screen.findByRole("list", { name: "Sections" });
  return router;
}

const sectionNames = () =>
  within(screen.getByRole("list", { name: "Sections" }))
    .getAllByRole("listitem")
    .map((row) => row.querySelector(".section-row__name")?.textContent);

let batches: ReturnType<typeof fakeBatches>;

beforeEach(() => {
  onPhone();
  batches = fakeBatches();
  batches.getListingBatch.mockResolvedValue(null);
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  fakeListings().listGarmentProfiles.mockResolvedValue([]);
  fakeListings().listListingDesigns.mockResolvedValue([]);
  fakeListings().getWorkspace.mockResolvedValue({ shop_name: "Pine", storage_id: "w1" });
  mockSeoReadiness({ ready: false, has_design: true, batch_pending: false, deploying: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the phone listing page", () => {
  it("shows the gallery as its hero, counting the pictures, and opens the slideshow on a tap", async () => {
    await openListing({
      media: [
        { template: "flat-lay-01", colour: "black" },
        { template: "flat-lay-01", colour: "ivory" },
        "./size-guide.png",
      ],
    });

    expect(screen.getByText("1/3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Open the slideshow/ }));
    expect(await screen.findByRole("dialog", { name: /preview 1 of 3/ })).toBeInTheDocument();
  });

  it("has no hero picture or count without images", async () => {
    await openListing({ media: [] });

    expect(screen.queryByRole("button", { name: /Open the slideshow/ })).toBeNull();
    expect(screen.queryByText(/^\d+\/\d+$/)).toBeNull();
  });

  it("lists a stock listing's sections, Design first", async () => {
    await openListing();

    expect(sectionNames()).toEqual([
      "Design",
      "Variants",
      "Pricing",
      "Listing images",
      "Listing details",
    ]);
    expect(screen.getByText("5 of 5 sections ready")).toBeInTheDocument();
    // The desktop's tab strip is gone.
    expect(screen.queryByRole("tablist", { name: "Listing sections" })).toBeNull();
  });

  it("adds Customisation and Buyer messages for a custom listing", async () => {
    await openListing({ kind: "custom", custom: { brief: "", questions: [], messages: {} } });

    expect(sectionNames()).toEqual([
      "Design",
      "Variants",
      "Pricing",
      "Listing images",
      "Listing details",
      "Customisation",
      "Buyer messages",
    ]);
  });

  it("draws every section's icon in the shop's green, as the prototype did", async () => {
    await openListing({ kind: "custom", custom: { brief: "", questions: [], messages: {} } });

    const icons = screen
      .getByRole("list", { name: "Sections" })
      .querySelectorAll(".section-row__icon");
    expect(icons).toHaveLength(7);
    for (const icon of icons) expect(icon).toHaveClass("bg-accent-2-100", "text-accent-2-700");
  });

  it("rules the rows off in one card, with no gap of the panel's between them", async () => {
    await openListing();

    const list = screen.getByRole("list", { name: "Sections" });
    expect(list).toHaveClass("rounded-[22px]");
    expect(list).not.toHaveClass("gap-3");
    for (const row of within(list).getAllByRole("listitem")) expect(row).toHaveClass("border-b");
  });

  it("gives each row its summary and its issue count", async () => {
    const issues = [
      { severity: "block", tab: "pricing", where: "Pricing", message: "No pricing plan" },
    ] as Issue[];
    await openListing({ colors: ["black", "ivory"], issues });

    const pricing = screen.getByRole("link", { name: /^Pricing/ });
    expect(pricing).toHaveTextContent("No prices yet");
    expect(within(pricing).getByText("1")).toHaveClass("tab-badge");
    expect(screen.getByRole("link", { name: /^Variants/ })).toHaveTextContent("2 colours");
    expect(screen.getByText("4 of 5 sections ready")).toBeInTheDocument();
  });

  it("opens a section at its own address, and Back returns to the list", async () => {
    const router = await openListing();

    fireEvent.click(screen.getByRole("link", { name: /^Pricing/ }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/pricing"),
    );
    // The section's name sits in the pinned bar, beside the round buttons.
    const bar = screen.getByRole("heading", { name: "Pricing" }).closest(".section-bar");
    expect(bar).not.toBeNull();
    expect(
      within(bar as HTMLElement).getByRole("group", { name: "Listing actions" }),
    ).toBeVisible();
    expect(await screen.findByLabelText("Pricing plan")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sections" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back to Listing" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/take-a-hike"));
    expect(await screen.findByRole("list", { name: "Sections" })).toBeInTheDocument();
  });

  it("opens the Design section on the artwork strip, and a section from a shared link", async () => {
    fakeListings().getListing.mockResolvedValue(listingDetail());
    const router = openAt("/listings/take-a-hike/design");

    expect(await screen.findByRole("heading", { name: "Design" })).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: /Design file/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to Listing" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/take-a-hike"));
  });

  it("opens the section an issue's Fix names", async () => {
    const issues = [
      { severity: "block", tab: "pricing", where: "Pricing", message: "No pricing plan" },
    ] as Issue[];
    const router = await openListing({ issues });

    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    fireEvent.click(screen.getByRole("button", { name: "Fix: No pricing plan" }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/pricing"),
    );
  });

  it("pins Mark reviewed, Deploy and ⋯, with the editor's actions behind ⋯", async () => {
    batches.getListingBatch.mockResolvedValue({
      batch_id: "b1",
      label: "heavyweight-tee · 27 Sep 11:42",
      row_id: "r1",
      reviewed: false,
      reviewable: true,
    });
    const mark = batches.setReviewed.mockResolvedValue({
      rows: [{ id: "r1", reviewed: true }],
    } as never);
    await openListing();

    const pins = screen.getByRole("group", { name: "Listing actions" });
    fireEvent.click(await within(pins).findByRole("button", { name: "Mark reviewed" }));
    expect(await within(pins).findByRole("button", { name: "Reviewed" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(mark).toHaveBeenCalledWith("b1", "r1", true);
    expect(within(pins).getByRole("button", { name: "Deploy changes" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = within(screen.getByRole("dialog", { name: "take-a-hike" }));
    expect(sheet.getByRole("button", { name: "Create listing template" })).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Mark reviewed" })).toBeNull();
  });

  it("makes a listing template from ⋯, opening the new template as the desktop does", async () => {
    const router = await openListing();

    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = within(screen.getByRole("dialog", { name: "take-a-hike" }));
    fireEvent.click(sheet.getByRole("button", { name: "Create listing template" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/listing-templates/new"));
    expect(router.state.location.search).toBe("?from_listing=take-a-hike");
  });

  it("has no Deploy before the listing is saved", async () => {
    fakeListings().getListingDraft.mockResolvedValue(listingDetail({ name: "" }));
    const router = createMemoryRouter(
      [
        {
          path: "/listings/new",
          element: <ListingEditorPage />,
          children: [{ path: ":section", element: null }],
        },
      ],
      { initialEntries: ["/listings/new"] },
    );
    render(<RouterProvider router={router} />);
    await screen.findByRole("list", { name: "Sections" });

    expect(screen.queryByRole("button", { name: "Deploy changes" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /^Pricing/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/new/pricing"));
  });
});

describe("the section rows' pictures", () => {
  const COLOURS = Array.from({ length: 12 }, (_, at) => `colour-${String(at).padStart(2, "0")}`);

  /** The colours the editor asked the template to sample, per request. */
  function garment(colorHex: Record<string, string> = {}): string[][] {
    const sampled: string[][] = [];
    fakeListings().listGarmentProfiles.mockResolvedValue([
      {
        name: "comfort-colors-1717",
        sizes: ["S", "3XL"],
        colors: Object.fromEntries(COLOURS.map((colour) => [colour, "light"])),
        color_hex: colorHex,
        preview_template: "flat-lay-01",
      },
    ] as never);
    fakeApi().on("GET", "/api/templates/{name}/swatches", ({ query }) => {
      const asked = (query.get("colours") ?? "").split(",");
      sampled.push(asked);
      return Object.fromEntries(
        COLOURS.map((colour, at) => [colour, `#0000${at + 10}`]).filter(([colour]) =>
          asked.includes(colour as string),
        ),
      );
    });
    return sampled;
  }

  it("dots the Variants row with the colours on sale, ten at most", async () => {
    garment();
    await openListing({ colors: COLOURS });

    const row = screen.getByRole("link", { name: /^Variants/ });
    await waitFor(() => expect(row.querySelectorAll(".section-row__dot")).toHaveLength(10));
    expect(row.querySelector(".section-row__dot")).toHaveStyle({ background: "#000010" });
    expect(row).toHaveTextContent("+2");
  });

  it("dots a colour in its garment profile's dye, sampling only the colours without one", async () => {
    const sampled = garment({ "colour-00": "#e1d0a6" });
    await openListing({ colors: COLOURS });

    const row = screen.getByRole("link", { name: /^Variants/ });
    await waitFor(() => expect(row.querySelectorAll(".section-row__dot")).toHaveLength(10));
    const dots = row.querySelectorAll(".section-row__dot");
    expect(dots[0]).toHaveStyle({ background: "#e1d0a6" });
    expect(dots[1]).toHaveStyle({ background: "#000011" });
    expect(sampled.length).toBeGreaterThan(0);
    expect(sampled.flat()).not.toContain("colour-00");
  });

  it("shows the design's thumbnail on the Design row, both of a light and dark pair", async () => {
    await openListing({
      design: { "on-light": "designs/sunrise.png", "on-dark": "designs/dusk.png" },
    });

    const pictures = [...screen.getByRole("link", { name: /^Design/ }).querySelectorAll("img")];
    expect(pictures.map((img) => img.getAttribute("src"))).toEqual([
      expect.stringMatching(/sunrise.*thumbnail/),
      expect.stringMatching(/dusk.*thumbnail/),
    ]);
  });

  it("shows a custom listing's style reference on the Design row", async () => {
    await openListing({
      kind: "custom",
      custom: { brief: "", questions: [], messages: {}, style_reference: "style.png" },
    });

    const picture = screen.getByRole("link", { name: /^Design/ }).querySelector("img");
    expect(picture?.getAttribute("src")).toMatch(/style-references.*take-a-hike.*thumbnail/);
  });
});

describe("the section rows' summaries", () => {
  const proof = (id: string) => ({
    id,
    model: "gpt-image-2",
    made_at: "2026-12-03T09:00:00Z",
    verdict: "ok",
    warning: null,
    role: "candidate" as const,
  });
  const sample = (id: string, proofs: string[]) => ({
    id,
    label: id,
    answers: {},
    proofs: proofs.map(proof),
    run: null,
    saved_at: "2026-12-03T09:00:00Z",
  });

  it("counts the title and tags on the Listing details row, over the title's start", async () => {
    const base = listingDetail();
    await openListing({ etsy: { ...base.etsy, title: "Take a hike tee", tags: ["hiking"] } });

    const row = screen.getByRole("link", { name: /^Listing details/ });
    expect(row).toHaveTextContent("15/140 title · 1/13 tags");
    expect(row).toHaveTextContent("Take a hike tee");
  });

  it("counts a custom listing's questions, samples and proofs, and shows a proof of each sample", async () => {
    fakeApi().on("GET", "/api/listings/{name}/samples", () => ({
      samples: [sample("s1", ["v1", "v2"]), sample("s2", ["v1"]), sample("s3", [])],
      run: null,
      thread: null,
      max_spend: "0.60",
    }));
    await openListing({
      kind: "custom",
      custom: { brief: "", questions: [{ id: "pet", label: "Pet" }], messages: {} },
    } as never);

    const row = screen.getByRole("link", { name: /^Customisation/ });
    await waitFor(() => expect(row).toHaveTextContent("1 question · 3 samples · 3 proofs"));
    const pictures = [...row.querySelectorAll("img")].map((img) => img.getAttribute("src"));
    expect(pictures).toEqual([
      expect.stringMatching(/samples%2Fs1%2Fproofs%2Fv1/),
      expect.stringMatching(/samples%2Fs2%2Fproofs%2Fv1/),
    ]);
  });

  it("counts every buyer message on its row", async () => {
    await openListing({ kind: "custom", custom: { brief: "", questions: [], messages: {} } });

    expect(screen.getByRole("link", { name: /^Buyer messages/ })).toHaveTextContent(
      "7 messages · all shop default",
    );
  });

  it("draws the video as a tile on the Listing images row, not a broken picture", async () => {
    await openListing({ media: [{ template: "flat-lay-01", colour: "black" }, "./clip.mp4"] });

    const row = screen.getByRole("link", { name: /^Listing images/ });
    expect(row.querySelectorAll("img")).toHaveLength(1);
    expect(row.querySelector(".section-row__video")).not.toBeNull();
  });
});

/** An image's page (PR 2, plan P6) at an address inside the Listing images section. */
describe("the phone image page", () => {
  const media = [
    { id: "flat-lay-01-black", template: "flat-lay-01", colour: "black" },
    "./size-guide.png",
  ];
  const imagePage = () => screen.findByRole("dialog", { name: /^Image \d+ of 2$/ });

  beforeEach(() => {
    fakeListings().listCommonMedia.mockResolvedValue([]);
    fakeListings().listListingMediaFiles.mockResolvedValue([]);
  });

  it("opens from a row of the images section, and Images goes back to the list", async () => {
    fakeListings().getListing.mockResolvedValue(listingDetail({ media }));
    const router = openAt("/listings/take-a-hike/images");

    fireEvent.click(await screen.findByRole("button", { name: "Open Size Guide" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/@2"),
    );
    const page = within(await imagePage());
    // The section stays mounted under the page.
    expect(screen.getByRole("heading", { name: "Listing images" })).toBeInTheDocument();
    fireEvent.click(page.getByRole("button", { name: "Back to Images" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images"),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens from a link by entry id, and goes back to the images section", async () => {
    fakeListings().getListing.mockResolvedValue(listingDetail({ media }));
    const router = openAt("/listings/take-a-hike/images/flat-lay-01-black");

    const page = within(await screen.findByRole("dialog", { name: "Image 1 of 2" }));
    fireEvent.click(page.getByRole("button", { name: "Back to Images" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images"),
    );
    expect(await screen.findByRole("button", { name: "Open Size Guide" })).toBeInTheDocument();
  });
});

/** Edit from the slideshow (PR 4, plan P8): the image page over the Lightbox, and back. */
describe("editing from the phone's slideshow", () => {
  const media = [
    { id: "flat-lay-01-black", template: "flat-lay-01", colour: "black" },
    { id: "flat-lay-01-ivory", template: "flat-lay-01", colour: "ivory" },
    "./size-guide.png",
  ];

  beforeEach(() => {
    fakeListings().listCommonMedia.mockResolvedValue([]);
    fakeListings().listListingMediaFiles.mockResolvedValue([]);
  });

  it("opens the picture's page, and Slideshow returns to the same picture", async () => {
    const router = await openListing({ media });
    fireEvent.click(screen.getByRole("button", { name: /Open the slideshow/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Next preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Next preview" }));
    expect(screen.getByRole("dialog", { name: "size-guide, preview 3 of 3" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/@3"),
    );
    const page = within(await screen.findByRole("dialog", { name: "Image 3 of 3" }));

    fireEvent.click(page.getByRole("button", { name: "Back to Slideshow" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/take-a-hike"));
    expect(
      await screen.findByRole("dialog", { name: "size-guide, preview 3 of 3" }),
    ).toBeInTheDocument();
  });

  it("closes the slideshow with the phone's Back, back on the list of sections", async () => {
    const router = await openListing({ media });
    fireEvent.click(screen.getByRole("button", { name: /Open the slideshow/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await screen.findByRole("dialog", { name: "Image 1 of 3" });

    await act(() => router.navigate(-1));
    expect(
      await screen.findByRole("dialog", { name: /flat-lay-01 · black, preview 1 of 3/ }),
    ).toBeInTheDocument();
    await act(() => router.navigate(-1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/listings/take-a-hike");
    expect(screen.getByRole("list", { name: "Sections" })).toBeInTheDocument();
  });
});
