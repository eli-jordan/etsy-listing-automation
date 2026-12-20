import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UseAutosave } from "../../hooks/useAutosave";
import { fakeCalibrator } from "../../test/calibrator";
import { must } from "../../test/helpers";
import { fakeListings, listingDetail } from "../../test/listings";
import { WithPhoneAddress } from "../../test/phoneAddress";
import { renderAt } from "../../test/router";
import { drag, onPhone, swipeCardOpen } from "../../test/touch";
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

function entriesOf(onUpdate: ReturnType<typeof vi.fn>): MediaEntry[] {
  return (onUpdate.mock.lastCall?.[0] as { media: MediaEntry[] }).media;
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
    const opens = rows().map((r) => within(r).getByRole("button", { name: /^Open / }));
    expect(opens.map((open) => open.getAttribute("aria-label"))).toEqual([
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

  it("draws Add image in the accent while the gallery has room", () => {
    mount();
    expect(screen.getByRole("button", { name: "Add image" })).toHaveClass("btn-primary");
  });

  it("keeps Add image quiet and disabled once the gallery holds 20 images", () => {
    mount({ media: Array.from({ length: edits.MAX_IMAGES }, (_, i) => `./${i}.png`) });
    const add = screen.getByRole("button", { name: "Add image" });
    expect(add).toBeDisabled();
    expect(add).toHaveClass("btn-quiet");
    expect(add).not.toHaveClass("btn-primary");
    expect(
      screen.getByText("At Etsy's 20-image limit — remove one before adding another"),
    ).toBeInTheDocument();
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

  it("says nothing under its counts while the gallery has room", () => {
    mount();
    expect(screen.queryByText(/Drag ⋮⋮ to reorder/)).toBeNull();
    expect(screen.getByText(/^3 of 20 images · 1 of \d+ videos$/)).toBeInTheDocument();
  });

  it("removes a row swiped left from its red Remove, one row open at a time", () => {
    const { onUpdate, detail } = mount();
    expect(
      within(row(2)).getByRole("button", { name: "Remove Fence 01 · Ivory" }).parentElement,
    ).toHaveClass("opacity-0");
    swipeCardOpen(row(0));
    const remove = within(row(0)).getByRole("button", { name: "Remove Flat Lay 01 · Black" });
    expect(remove.parentElement).not.toHaveClass("opacity-0");
    expect(remove.firstElementChild).toHaveClass("bg-danger");
    // Swiping another row closes the first.
    swipeCardOpen(row(2));
    expect(remove.parentElement).toHaveClass("opacity-0");
    fireEvent.click(within(row(2)).getByRole("button", { name: "Remove Fence 01 · Ivory" }));
    expect(onUpdate).toHaveBeenCalledWith(edits.removeAt(detail, 2));
  });

  it("closes an open row on a press elsewhere, or a tap on it, without opening the image", () => {
    mount();
    swipeCardOpen(row(3));
    const remove = within(row(3)).getByRole("button", { name: "Remove Sizes" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Add image" }));
    expect(remove.parentElement).toHaveClass("opacity-0");
    swipeCardOpen(row(3));
    const open = within(row(3)).getByRole("button", { name: "Open Sizes" });
    fireEvent.pointerDown(open);
    fireEvent.click(open);
    expect(remove.parentElement).toHaveClass("opacity-0");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("slides a row open when its Remove takes the keyboard's focus", () => {
    mount();
    const remove = within(row(2)).getByRole("button", { name: "Remove Fence 01 · Ivory" });
    act(() => remove.focus());
    expect(remove.parentElement).not.toHaveClass("opacity-0");
    act(() => remove.blur());
    expect(remove.parentElement).toHaveClass("opacity-0");
  });

  it("leaves the swipe to the handle's own drag", () => {
    vi.useFakeTimers();
    layRowsOut();
    mount();
    act(() => drag(handleOf(2), [20, 220], [300, 220]));
    act(() => vi.advanceTimersByTime(500));
    const remove = within(row(2)).getByRole("button", { name: "Remove Fence 01 · Ivory" });
    expect(remove.parentElement).toHaveClass("opacity-0");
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

  it("heads the page like a section: the pinned round Back, the bar's title, then ⋯", async () => {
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
    expect(opened.getByRole("button", { name: "More actions" })).toHaveClass(
      "glass-clear",
      "size-[40px]",
    );
    for (const name of ["Previous image", "Next image", "Full screen", "Remove image"]) {
      expect(opened.queryByRole("button", { name })).toBeNull();
    }
    // The list reorders, so the page has no Place in the gallery.
    expect(opened.queryByRole("region", { name: "Place in the gallery" })).toBeNull();
    expect(opened.queryByRole("button", { name: "Move earlier" })).toBeNull();
  });

  it("swipes the picture to the neighbouring image, and goes back to the list", async () => {
    onPhone({ reducedMotion: true });
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    const picture = must(opened.getByRole("img", { name: "Fence 01 · Ivory" }).parentElement);
    act(() => drag(picture, [300, 200], [60, 200]));
    expect(page()).toHaveAccessibleName("Image 4 of 4");
    // Past the last image the picture resists, and the page stays.
    act(() => drag(must(within(page()).getByRole("img").parentElement), [300, 200], [60, 200]));
    expect(page()).toHaveAccessibleName("Image 4 of 4");
    act(() => drag(must(within(page()).getByRole("img").parentElement), [60, 200], [300, 200]));
    expect(page()).toHaveAccessibleName("Image 3 of 4");
    fireEvent.click(within(page()).getByRole("button", { name: "Back to Images" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("removes the image from its ⋯ and closes", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    fireEvent.click(opened.getByRole("button", { name: "More actions" }));
    const menu = within(await screen.findByRole("dialog", { name: "Fence 01 · Ivory" }));
    const remove = menu.getByRole("button", { name: "Remove image" });
    expect(remove).toHaveClass("btn-quiet--danger");
    fireEvent.click(remove);
    expect(onUpdate).toHaveBeenCalledWith(edits.removeAt(detail, 2));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens the Lightbox at the image from a tap on its picture", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    fireEvent.click(opened.getByRole("img", { name: "Fence 01 · Ivory" }));
    expect(await screen.findByText("3 / 4")).toBeInTheDocument();
  });

  it("opens the Lightbox from a button a keyboard and a screen reader reach", async () => {
    mount();
    const opened = await openPage("Spin");
    fireEvent.click(opened.getByRole("button", { name: "Open Spin in the slideshow" }));
    expect(await screen.findByText("2 / 4")).toBeInTheDocument();
  });

  it("changes the image's colour from its picker, in its place", async () => {
    const { onUpdate, detail } = mount();
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    fireEvent.click(card.getByRole("radio", { name: "ivory" }));
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(card.getByRole("radio", { name: "black" }));
    expect(onUpdate).toHaveBeenLastCalledWith(edits.recolour(detail, 2, "black"));
    expect(entriesOf(onUpdate)).toEqual([BLACK, SPIN, { ...IVORY, colour: "black" }, SIZES]);
  });

  it("draws each colour as a swatch of its cloth, the image's ringed and named", async () => {
    fakeListings().listGarmentProfiles.mockResolvedValue([
      {
        name: "comfort-colors-1717",
        sizes: ["S"],
        colors: { black: "dark", ivory: "light" },
        color_hex: {},
        preview_template: "flat-lay-01",
      },
    ]);
    fakeCalibrator().getTemplateSwatch.mockImplementation((_template, colour) =>
      Promise.resolve(colour === "black" ? "#111111" : "#eeeedd"),
    );
    mount({ garment_profile: "comfort-colors-1717" });
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    const shade = (name: string) =>
      must(card.getByRole("radio", { name }).querySelector<HTMLElement>(".color-row__swatch"));

    await vi.waitFor(() => expect(shade("black").style.background).toBe("rgb(17, 17, 17)"));
    expect(shade("ivory").style.background).toBe("rgb(238, 238, 221)");
    expect(card.getByRole("radio", { name: "ivory" })).toHaveClass(/inset_0_0_0_2px/);
    expect(card.getByRole("radio", { name: "black" })).not.toHaveClass(/inset_0_0_0_2px/);
    // The circles carry no words, so the picked colour is named beside the label.
    expect(card.getByText("ivory")).toBeVisible();
  });

  it("marks a colour the template already has its own image in, which can't be picked", async () => {
    const { onUpdate } = mount({ media: [...MEDIA, { template: "fence-01", colour: "black" }] });
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    const taken = card.getByRole("radio", { name: "black, already in the gallery" });
    expect(taken).toBeDisabled();
    fireEvent.click(taken);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("draws the template card as the phone's: the image's colour, then Adjust position", async () => {
    mount();
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    const colour = card.getByRole("radiogroup", { name: "Colour" });
    expect(within(colour).getByRole("radio", { name: "ivory" })).toBeChecked();
    expect(within(colour).getByRole("radio", { name: "black" })).not.toBeChecked();
    expect(
      card.getByText("Adjust position applies to every colour of this template."),
    ).toBeVisible();
    expect(card.queryByRole("button", { name: /remaining colours/ })).toBeNull();
    expect(card.queryByRole("switch")).toBeNull();
  });

  it("locks a swatch photo's colour, with no swatch switch", async () => {
    const { onUpdate } = mount({
      etsy: { ...listingDetail().etsy, variation_images: "fence-01" },
    } as Partial<ListingDetail>);
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    expect(card.getByText("A colour swatch stays ivory")).toBeVisible();
    expect(card.queryByRole("radio", { name: "black" })).toBeNull();
    expect(card.getByRole("radio", { name: "ivory" })).toBeDisabled();
    expect(card.queryByRole("switch")).toBeNull();
    fireEvent.click(card.getByRole("radio", { name: "ivory" }));
    expect(onUpdate).not.toHaveBeenCalled();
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
  return (
    <WithPhoneAddress media={detail.media}>
      <ImagesTab detail={detail} onUpdate={update} {...editor.edit} />
    </WithPhoneAddress>
  );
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

  it("stays on the image's page when its colour changes, at the same address", async () => {
    const router = at("/listings/take-a-hike");
    const opened = await openPage("Fence 01 · Ivory");
    const card = within(await opened.findByRole("region", { name: "Mockup template" }));
    fireEvent.click(card.getByRole("radio", { name: "black" }));
    expect(await within(page()).findByRole("heading", { name: "Fence 01 · Black" })).toBeVisible();
    expect(page()).toHaveAccessibleName("Image 3 of 4");
    expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/fence-01-ivory");
  });

  it("is the gallery position for an image with no id, and steps in place", async () => {
    onPhone({ reducedMotion: true });
    const router = at("/listings/take-a-hike");
    await openPage("Spin");
    expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/@2");
    const picture = must(
      within(page()).getByLabelText("Spin", { selector: "video" }).parentElement,
    );
    act(() => drag(picture, [300, 200], [60, 200]));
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

describe("adding an image from a mockup template on a phone", () => {
  const detail = listingDetail({
    name: "take-a-hike",
    colors: ["black", "ivory"],
    design_content_hash: "d1",
    media: MEDIA,
  });
  const at = (path: string) =>
    renderAt(path, { "/listings/:name/*": <Routed initial={detail} /> }).router;
  const addScreen = () => within(screen.getByRole("dialog", { name: "Add image" }));

  async function pickTemplate(name: string) {
    fireEvent.click(await screen.findByRole("button", { name: "Add image" }));
    fireEvent.click(await screen.findByText(name));
  }

  it("opens a screen of its own that previews the first colour the gallery lacks", async () => {
    const router = at("/listings/take-a-hike");
    await pickTemplate("fence-01");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/+fence-01"),
    );
    const add = addScreen();
    expect(add.getByRole("heading", { name: "Fence 01 · Black" })).toBeInTheDocument();
    expect(add.getByRole("radio", { name: "black" })).toBeChecked();
    expect(add.getByRole("radio", { name: "ivory, already in the gallery" })).toBeDisabled();
    expect(add.getByRole("img")).toHaveAttribute("src", expect.stringContaining("colour=black"));
    expect(screen.queryByRole("dialog", { name: "Add media" })).toBeNull();
  });

  it("adds the one image and opens its page, whose Back goes to the list", async () => {
    const router = at("/listings/take-a-hike");
    await pickTemplate("flat-lay-01");
    fireEvent.click(await addScreen().findByRole("radio", { name: "ivory" }));
    fireEvent.click(addScreen().getByRole("button", { name: "Add to gallery" }));
    expect(await screen.findByRole("dialog", { name: "Image 5 of 5" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/listings/take-a-hike/images/@5");
    expect(within(page()).getByRole("heading", { name: "Flat Lay 01 · Ivory" })).toBeVisible();
    fireEvent.click(within(page()).getByRole("button", { name: "Back to Images" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rows()).toHaveLength(5);
  });

  it("goes back to the list without adding anything", async () => {
    at("/listings/take-a-hike");
    await pickTemplate("fence-01");
    fireEvent.click(await addScreen().findByRole("button", { name: "Back to Images" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rows()).toHaveLength(4);
  });
});

describe("colour swatches on a phone", () => {
  const swatchOn = (template: string) =>
    ({ etsy: { ...listingDetail().etsy, variation_images: template } }) as Partial<ListingDetail>;
  const picker = () => within(screen.getByRole("dialog", { name: "Choose a swatch template" }));

  beforeEach(() => {
    fakeCalibrator().listTemplates.mockResolvedValue([
      summary("flat-lay-01"),
      summary("fence-01"),
      { ...summary("group-01"), kind: "multiple" },
    ]);
  });

  it("offers to enable them while they're off", () => {
    mount();
    expect(screen.getByRole("button", { name: /Enable colour swatches/ })).toHaveTextContent(
      "A photo beside each colour a buyer picks",
    );
  });

  it("lists only colour templates in the picker, and picking one makes it the swatch template", async () => {
    const { onUpdate, detail } = mount();
    fireEvent.click(screen.getByRole("button", { name: /Enable colour swatches/ }));
    expect(await picker().findByText("flat-lay-01")).toBeInTheDocument();
    expect(picker().queryByText("group-01")).toBeNull();
    fireEvent.click(picker().getByText("flat-lay-01"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      edits.chooseSwatchTemplate({ ...detail, newSample: null }, "flat-lay-01"),
    );
    await vi.waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Choose a swatch template" })).toBeNull(),
    );
  });

  it("disables a template whose photos don't fit under Etsy's limit, saying why", async () => {
    const media: MediaEntry[] = [BLACK, ...Array.from({ length: 18 }, (_, i) => `./${i}.png`)];
    const { onUpdate } = mount({ media });
    fireEvent.click(screen.getByRole("button", { name: /Enable colour swatches/ }));
    expect(await picker().findByText("needs 2 places, 1 left")).toBeInTheDocument();
    fireEvent.click(picker().getByText("fence-01"));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("can't be enabled before the listing sells a colour", () => {
    mount({ colors: [] });
    const enable = screen.getByRole("button", { name: /Enable colour swatches/ });
    expect(enable).toBeDisabled();
    expect(enable).toHaveTextContent("Pick colours on Variants first");
  });

  it("names the template and counts its photos while they're on", () => {
    mount(swatchOn("fence-01"));
    expect(screen.getByText("Colour swatches · Fence 01")).toBeInTheDocument();
    expect(screen.getByText("1 photo · black has none")).toBeInTheDocument();
  });

  it("changes the template from the row's ⋯, through the same picker", async () => {
    const { onUpdate, detail } = mount(swatchOn("fence-01"));
    fireEvent.click(screen.getByRole("button", { name: "Colour swatch actions" }));
    fireEvent.click(await screen.findByRole("button", { name: "Change template" }));
    expect(await picker().findByText("In use")).toBeInTheDocument();
    fireEvent.click(picker().getByText("flat-lay-01"));
    expect(onUpdate).toHaveBeenLastCalledWith(
      edits.chooseSwatchTemplate({ ...detail, newSample: null }, "flat-lay-01"),
    );
  });

  it("turns them off from the row's ⋯, keeping every photo", async () => {
    const { onUpdate } = mount(swatchOn("fence-01"));
    fireEvent.click(screen.getByRole("button", { name: "Colour swatch actions" }));
    fireEvent.click(await screen.findByRole("button", { name: "Turn off colour swatches" }));
    expect(onUpdate).toHaveBeenLastCalledWith({ etsy: { variation_images: null } });
  });

  it("goes back to the list with a ◆ row for each new photo", async () => {
    const initial = listingDetail({
      name: "take-a-hike",
      colors: ["black", "ivory"],
      design_content_hash: "d1",
      media: MEDIA,
    });
    renderAt("/listings/take-a-hike", { "/listings/:name/*": <Routed initial={initial} /> });
    fireEvent.click(await screen.findByRole("button", { name: /Enable colour swatches/ }));
    fireEvent.click(await picker().findByText("fence-01"));
    await vi.waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Choose a swatch template" })).toBeNull(),
    );
    expect(rows()).toHaveLength(5);
    expect(within(row(4)).getByText("Swatch")).toBeInTheDocument();
    expect(within(row(2)).getByText("Swatch")).toBeInTheDocument();
    expect(screen.getByText("Colour swatches · Fence 01")).toBeInTheDocument();
  });
});
