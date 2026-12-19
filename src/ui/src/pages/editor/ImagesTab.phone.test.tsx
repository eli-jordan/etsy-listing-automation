import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UseAutosave } from "../../hooks/useAutosave";
import { fakeCalibrator } from "../../test/calibrator";
import { must } from "../../test/helpers";
import { fakeListings, listingDetail } from "../../test/listings";
import { renderAt } from "../../test/router";
import { drag, onPhone } from "../../test/touch";
import type { ListingDetail, MediaEntry, TemplateSummary } from "../../types";
import { ImagesTab } from "./ImagesTab";
import * as edits from "./mediaEdits";
import { useImageEditorRoute } from "./useImageEditorRoute";

/** The phone's Listing images (interactions.md, *Listing images* and *Image page*): a list with
 * handles, and a tap opening the image's own page. */

const BLACK = { id: "flat-lay-01-black", template: "flat-lay-01", colour: "black" };
const IVORY = { id: "fence-01-ivory", template: "fence-01", colour: "ivory" };
const SPIN = "./spin.mp4";
const SIZES = "./sizes.png";
const MEDIA: MediaEntry[] = [BLACK, SPIN, IVORY, SIZES];

function summary(name: string): TemplateSummary {
  return {
    name,
    kind: "colour-matrix",
    colours: ["black", "ivory", "white"],
    photos: [],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: 400,
    height: 400,
    renderer: "photo-warp",
  } as TemplateSummary;
}

function mount(over: Partial<ListingDetail> = {}) {
  const onUpdate = vi.fn();
  const detail = listingDetail({
    colors: ["black", "ivory"],
    design_content_hash: "d1",
    media: MEDIA,
    ...over,
  });
  const view = render(<ImagesTab detail={detail} onUpdate={onUpdate} />);
  return { onUpdate, detail, view };
}

const list = () => screen.getByRole("list", { name: "Listing images" });
const rows = () => within(list()).getAllByRole("listitem");
const row = (index: number) => must(rows()[index]);
const handleOf = (index: number) => within(row(index)).getByTitle("Drag to reorder");
const page = () => screen.getByRole("dialog", { name: /^Image \d+ of \d+$/ });

async function openPage(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${label}` }));
  return within(page());
}

/** Rows 80px tall, 10px apart, from the top of the page. */
function layRowsOut() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const index =
      this.tagName === "LI" ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;
    const top = index * 90;
    return {
      top,
      bottom: top + 80,
      height: 80,
      left: 0,
      right: 390,
      width: 390,
      x: 0,
      y: top,
    } as DOMRect;
  });
}

beforeEach(() => {
  onPhone();
  fakeCalibrator().listTemplates.mockResolvedValue([summary("flat-lay-01"), summary("fence-01")]);
  fakeListings().listCommonMedia.mockResolvedValue([]);
  fakeListings().listListingMediaFiles.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the images list on a phone", () => {
  it("lists the gallery in order, each row with its name and line", () => {
    mount({
      etsy: { ...listingDetail().etsy, variation_images: "fence-01" },
      issues: [{ severity: "block", message: "Image 3: a layer has no value", where: "" }],
    } as Partial<ListingDetail>);
    expect(rows().map((r) => within(r).getByRole("button").getAttribute("aria-label"))).toEqual([
      "Open Flat Lay 01 · Black",
      "Open Spin",
      "Open Fence 01 · Ivory",
      "Open Sizes",
    ]);
    expect(row(0)).toHaveTextContent("Etsy thumbnail");
    expect(row(1)).toHaveTextContent("Featured · shown 2nd");
    expect(within(row(2)).getByText("Swatch")).toBeInTheDocument();
    expect(within(row(0)).queryByText("Swatch")).toBeNull();
    expect(within(row(2)).getByTitle("Has problems to fix")).toBeInTheDocument();
    expect(within(row(0)).queryByTitle("Has problems to fix")).toBeNull();
    expect(screen.getByText("Swatches from fence-01")).toBeInTheDocument();
  });

  it("marks the video's row with a dark ▶ over its picture, keeping its Featured chip", () => {
    mount();
    expect(row(1).querySelector(".video-mark")).not.toBeNull();
    expect(row(1)).toHaveTextContent("Featured · shown 2nd");
    expect(row(0).querySelector(".video-mark")).toBeNull();
    expect(row(2).querySelector(".video-mark")).toBeNull();
  });

  it("gives the video no handle, since it stays second", () => {
    mount();
    expect(within(row(1)).queryByTitle("Drag to reorder")).toBeNull();
    expect(within(row(2)).getByTitle("Drag to reorder")).toBeInTheDocument();
  });

  it("opens the add-media sheet from Add image", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Add image" }));
    expect(screen.getByRole("dialog", { name: "Add media" })).toBeInTheDocument();
  });

  it("commits a handle drag through reorder, the video staying second", () => {
    vi.useFakeTimers();
    layRowsOut();
    const { onUpdate, detail } = mount();
    // The size chart (row 4, centre 310) dragged above the first row's centre.
    act(() => drag(handleOf(3), [20, 310], [20, 10]));
    act(() => vi.advanceTimersByTime(200));
    expect(onUpdate).toHaveBeenCalledWith(edits.reorder(detail, 3, 0));
    expect(onUpdate).toHaveBeenCalledWith({ media: [SIZES, SPIN, BLACK, IVORY] });
  });

  it("leaves the order alone after a drop the gallery refuses", () => {
    vi.useFakeTimers();
    layRowsOut();
    const { onUpdate } = mount();
    // Row 3 (centre 220) dropped between the first row and the video, the video's place.
    act(() => drag(handleOf(2), [20, 220], [20, 90]));
    act(() => vi.advanceTimersByTime(500));
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("the image page on a phone", () => {
  it("opens from a tap on the row, counting the image among the gallery", async () => {
    mount();
    await openPage("Fence 01 · Ivory");
    expect(page()).toHaveAccessibleName("Image 3 of 4");
  });

  it("heads the page like a section: the pinned round Back, the bar's title, round arrows", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    expect(opened.getByRole("button", { name: "Back to Images" })).toHaveClass(
      "phone:phone-pin-left",
    );
    expect(opened.getByRole("heading", { name: "Image 3 of 4" })).toHaveClass(
      "font-body",
      "text-base",
      "font-semibold",
    );
    for (const name of ["Previous image", "Next image"]) {
      expect(opened.getByRole("button", { name })).toHaveClass("glass-clear", "size-[40px]");
    }
  });

  it("steps to the neighbouring image, and goes back to the list", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    fireEvent.click(opened.getByRole("button", { name: "Next image" }));
    expect(page()).toHaveAccessibleName("Image 4 of 4");
    expect(within(page()).getByRole("button", { name: "Next image" })).toBeDisabled();
    fireEvent.click(within(page()).getByRole("button", { name: "Back to Images" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves the image earlier and later by the gallery's rules, with no Make thumbnail", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    const place = within(opened.getByRole("region", { name: "Place in the gallery" }));
    fireEvent.click(place.getByRole("button", { name: "Move later" }));
    expect(onUpdate).toHaveBeenLastCalledWith(edits.reorder(detail, 2, 3));
    // Earlier steps over the video, which keeps its place.
    fireEvent.click(place.getByRole("button", { name: "Move earlier" }));
    expect(onUpdate).toHaveBeenLastCalledWith(edits.reorder(detail, 2, 0));
    expect(place.queryByRole("button", { name: "Make thumbnail" })).toBeNull();
    expect(place.getByText("3 of 4")).toBeInTheDocument();
    expect(place.queryByText("Etsy thumbnail")).toBeNull();
  });

  it("removes the image from the gallery and closes", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    fireEvent.click(opened.getByRole("button", { name: "Remove image" }));
    expect(onUpdate).toHaveBeenCalledWith(edits.removeAt(detail, 2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the thumbnail, which can move no earlier", async () => {
    mount();
    const opened = await openPage("Flat Lay 01 · Black");
    const place = within(opened.getByRole("region", { name: "Place in the gallery" }));
    expect(place.getByText("1 of 4")).toBeInTheDocument();
    expect(place.getByText("Etsy thumbnail")).toHaveClass("chip--on");
    expect(place.getByRole("button", { name: "Move earlier" })).toBeDisabled();
    expect(place.queryByRole("button", { name: "Make thumbnail" })).toBeNull();
  });

  it("says the video stays second", async () => {
    mount();
    const opened = await openPage("Spin");
    expect(
      opened.getByText("Etsy shows a listing’s video second, so it stays in that place"),
    ).toBeInTheDocument();
    expect(opened.queryByRole("button", { name: "Make thumbnail" })).toBeNull();
  });

  it("adds and removes the template's colours from its chips", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    const state = { ...detail, newSample: null };
    fireEvent.click(card.getByRole("button", { name: "black" }));
    expect(onUpdate).toHaveBeenLastCalledWith(edits.toggleEntry(state, "fence-01", "black"));
    fireEvent.click(card.getByRole("button", { name: "ivory" }));
    expect(onUpdate).toHaveBeenLastCalledWith(edits.toggleEntry(state, "fence-01", "ivory"));
  });

  it("makes the template the swatch source exactly as the desktop toggle does", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    fireEvent.click(card.getByRole("switch", { name: /Use for Etsy colour swatches/ }));
    expect(onUpdate).toHaveBeenCalledWith(
      edits.toggleSwatchSource({ ...detail, newSample: null }, "fence-01"),
    );
  });

  it("draws the template card as the phone's: ✓ chips, then Design position, then the swatch card", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    expect(card.getByText("Colours in the gallery")).toBeInTheDocument();
    expect(card.getByText("1 of 2")).toBeInTheDocument();
    expect(card.getByRole("button", { name: "ivory" })).toHaveAttribute("aria-pressed", "true");
    expect(card.getByRole("button", { name: "black" })).toHaveAttribute("aria-pressed", "false");
    expect(card.queryByRole("button", { name: /remaining colours/ })).toBeNull();
    expect(card.getByText("Off · turning it on adds the 1 missing colour")).toBeInTheDocument();
  });

  it("opens the Lightbox at the image from Full screen", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    fireEvent.click(opened.getByRole("button", { name: "Full screen" }));
    expect(await screen.findByText("3 / 4")).toBeInTheDocument();
  });

  it("has no template card for a plain file", async () => {
    mount();
    const opened = await openPage("Sizes");
    expect(opened.queryByRole("region", { name: "Mockup template" })).toBeNull();
  });
});

/** The tab under the listing's route, as the listing page mounts it. */
function Routed({ initial }: { initial: ListingDetail }) {
  const [detail, setDetail] = useState(initial);
  const update = (patch: Record<string, unknown>) =>
    setDetail((now) => ({ ...now, ...patch }) as ListingDetail);
  const editor = useImageEditorRoute({
    detail,
    update,
    flush: vi.fn(),
    samples: null,
    autosave: { save: vi.fn(), refresh: vi.fn() } as unknown as UseAutosave,
    showImages: () => undefined,
  });
  return <ImagesTab detail={detail} onUpdate={update} {...editor.edit} />;
}

describe("the image page's address", () => {
  const detail = listingDetail({ name: "take-a-hike", colors: ["black", "ivory"], media: MEDIA });
  const at = (path: string) =>
    renderAt(path, { "/listings/:name/*": <Routed initial={detail} /> }).router;

  it("is the image's entry id, and Images goes back to the list", async () => {
    const router = at("/listings/take-a-hike");
    await openPage("Fence 01 · Ivory");
    expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/fence-01-ivory");
    fireEvent.click(within(page()).getByRole("button", { name: "Back to Images" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/listings/take-a-hike"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes back to the list when a colour chip takes the page's own image away", async () => {
    const router = at("/listings/take-a-hike");
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    fireEvent.click(card.getByRole("button", { name: "ivory" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/listings/take-a-hike"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open Fence 01 · Ivory" })).toBeNull();
  });

  it("is the gallery position for an image with no id, and steps in place", async () => {
    const router = at("/listings/take-a-hike");
    await openPage("Spin");
    expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/@2");
    fireEvent.click(within(page()).getByRole("button", { name: "Next image" }));
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/fence-01-ivory"),
    );
    expect(page()).toHaveAccessibleName("Image 3 of 4");
  });

  it("opens from a link, and goes back to the listing's images section", async () => {
    const router = at("/listings/take-a-hike/images/@4");
    expect(await screen.findByRole("dialog", { name: "Image 4 of 4" })).toBeInTheDocument();
    fireEvent.click(within(page()).getByRole("button", { name: "Back to Images" }));
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images"),
    );
  });
});
