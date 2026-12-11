import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListingTemplates } from "../../test/listingTemplates";
import type { ListingDetail, MediaFileSummary, TemplateSummary } from "../../types";
import { ImagesTab } from "./ImagesTab";
import { listingDetail, fakeListings } from "../../test/listings";
import { refusal } from "../../test/api";

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({ design: {}, ...over });
}

function summary(over: Partial<TemplateSummary> & { name: string }): TemplateSummary {
  return {
    kind: "colour-matrix",
    colours: ["black", "white"],
    photos: [],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: 480,
    height: 576,
    ...over,
  };
}

const FLAT_LAY = summary({ name: "flat-lay-01" });
const flatLay = (colour: string) => ({ template: "flat-lay-01", colour });
const BLACK_AND_WHITE = [flatLay("black"), flatLay("white")];

function sharedFile(name: string): MediaFileSummary {
  return { name, file: `common-media/${name}`, ref: `common-media/${name}`, kind: "image" };
}

function ownFile(name: string, kind: MediaFileSummary["kind"] = "image"): MediaFileSummary {
  return { name, file: `listings/take-a-hike/${name}`, ref: `./${name}`, kind };
}

type TabOptions = { templates?: TemplateSummary[] } & Partial<ComponentProps<typeof ImagesTab>>;

/** The tab over `detail(over)`, with `templates` as the calibrated library. */
function renderTab(over: Partial<ListingDetail> = {}, options: TabOptions = {}) {
  const { templates = [FLAT_LAY], ...props } = options;
  fakeCalibrator().listTemplates.mockResolvedValue(templates);
  const onUpdate = vi.fn();
  const view = render(<ImagesTab detail={detail(over)} onUpdate={onUpdate} {...props} />);
  return { onUpdate, ...view };
}

async function openTemplate(name = "flat-lay-01") {
  fireEvent.click(await screen.findByText(name));
}

async function openFiles() {
  fireEvent.click(await screen.findByRole("tab", { name: "Files" }));
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  fakeListings().listCommonMedia.mockResolvedValue([]);
  fakeListings().listListingMediaFiles.mockResolvedValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("ImagesTab", () => {
  it("lists calibrated templates but not ones still needing calibration", async () => {
    renderTab(
      {},
      { templates: [FLAT_LAY, summary({ name: "unfinished", status: "needs-calibration" })] },
    );
    await screen.findByText("flat-lay-01");
    expect(screen.queryByText("unfinished")).not.toBeInTheDocument();
  });

  it("lays out the stage's foot before there is anything to show, so the reel does not jump", async () => {
    renderTab({}, { templates: [] });
    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());

    expect(screen.getByText("Point at something on the left")).toBeInTheDocument();
    expect(document.querySelector(".preview-foot")).not.toBeNull();
  });

  it("expands a colour-matrix template into colour chips and adds one on click", async () => {
    const { onUpdate } = renderTab();
    await openTemplate();
    fireEvent.click(button("black"));

    expect(onUpdate).toHaveBeenCalledWith({ media: [flatLay("black")] });
  });

  it("adds a multiple-kind template with a single click and no colour", async () => {
    const { onUpdate } = renderTab(
      {},
      { templates: [summary({ name: "colour-chart-01", kind: "multiple", colours: [] })] },
    );
    await openTemplate("colour-chart-01");
    fireEvent.click(button("+ Add"));

    expect(onUpdate).toHaveBeenCalledWith({
      media: [{ template: "colour-chart-01", colour: null }],
    });
  });

  it("refuses to add past Etsy's 20-image limit", async () => {
    const { onUpdate } = renderTab({
      colors: ["black", "white"],
      media: Array.from({ length: 20 }, (_, i) => flatLay(`c${i}`)),
    });
    await openTemplate();
    fireEvent.click(button("white"));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("shows the reel with a position number and an Etsy-thumbnail marker on the first tile", () => {
    const { container } = renderTab({ media: BLACK_AND_WHITE }, { templates: [] });
    expect(screen.getByText("Etsy thumbnail")).toBeInTheDocument();
    const positions = Array.from(container.querySelectorAll(".rtile__pos")).map(
      (el) => el.textContent,
    );
    expect(positions).toEqual(["1", "2"]);
  });

  it("removes a reel tile when its × is clicked", () => {
    const { onUpdate } = renderTab({ media: [flatLay("black")] }, { templates: [] });
    fireEvent.click(button(/Remove/));
    expect(onUpdate).toHaveBeenCalledWith({ media: [] });
  });

  it("draws each reel tile in its own colour, not one photo for the whole set", () => {
    /* `template_preview_photo` answers "any one of them", so a reel keyed on
       the template name alone drew black and ivory identically. */
    renderTab({ media: BLACK_AND_WHITE });

    for (const colour of ["black", "white"]) {
      expect(screen.getByAltText(`flat-lay-01 · ${colour}`)).toHaveAttribute(
        "src",
        `/api/files/templates/flat-lay-01/${colour}?thumbnail=1`,
      );
    }
  });

  it("shows how many of a template's entries the listing already has", async () => {
    renderTab({ media: BLACK_AND_WHITE });
    expect(await screen.findByText("2 in listing")).toBeInTheDocument();
  });

  it("adds every colour the listing sells but this template is missing, in one click", async () => {
    const { onUpdate } = renderTab(
      { colors: ["black", "white", "moss"], media: [flatLay("black")] },
      { templates: [summary({ name: "flat-lay-01", colours: ["black", "white", "moss"] })] },
    );
    await openTemplate();
    fireEvent.click(button("+ Add all 2 remaining colours"));

    expect(onUpdate).toHaveBeenCalledWith({
      media: [flatLay("black"), flatLay("white"), flatLay("moss")],
    });
  });

  it("offers no add-all when only one colour is missing", async () => {
    renderTab({ colors: ["black", "white"], media: [flatLay("black")] });
    await openTemplate();
    expect(screen.queryByRole("button", { name: /Add all/ })).not.toBeInTheDocument();
  });

  it("opens the preview on the reel's first image before anything is clicked", async () => {
    renderTab({ colors: ["black", "white"], media: [flatLay("white"), flatLay("black")] });
    expect(await screen.findByText("mockup-templates/flat-lay-01/white.png")).toBeInTheDocument();
  });

  it("previews what the pointer is over, naming the file it would render from", async () => {
    renderTab({ colors: ["black"] });
    await openTemplate();
    fireEvent.mouseEnter(button("black"));

    expect(screen.getByAltText("flat-lay-01 · black")).toHaveAttribute(
      "src",
      "/api/files/templates/flat-lay-01/black",
    );
    expect(screen.getByText("mockup-templates/flat-lay-01/black.png")).toBeInTheDocument();
  });

  it("adds what is being previewed straight from the preview", async () => {
    const { onUpdate } = renderTab({ colors: ["black"] });
    await openTemplate();
    fireEvent.mouseEnter(button("black"));
    fireEvent.click(button("+ Add to listing"));

    expect(onUpdate).toHaveBeenCalledWith({ media: [flatLay("black")] });
  });

  it("names a scene template's fixed photo, which carries no colour", async () => {
    renderTab({}, { templates: [summary({ name: "sizing-chart", kind: "single", colours: [] })] });
    fireEvent.mouseEnter(await screen.findByText("sizing-chart"));
    expect(screen.getByText("mockup-templates/sizing-chart/scene.png")).toBeInTheDocument();
  });
});

describe("ImagesTab's Etsy colour-swatch toggle", () => {
  const swatches = { etsy: { ...detail().etsy, variation_images: "flat-lay-01" } };

  async function openWith(over: Partial<ListingDetail> = {}) {
    const view = renderTab(
      { colors: ["black", "white"], media: [flatLay("black")], ...over },
      { templates: [summary({ name: "flat-lay-01", colours: ["black", "white", "moss"] })] },
    );
    await openTemplate();
    return view.onUpdate;
  }

  const toggle = () => screen.queryByRole("switch", { name: /Etsy colour swatches/ });

  it("offers the toggle only on a template the listing's media already uses", async () => {
    /* `EtsyMediaStage.desired()` refuses a variation_images template that
       `media:` does not reference, so offering it on an unused template would
       be offering a state the engine will not accept. */
    await openWith({ media: [] });
    expect(toggle()).not.toBeInTheDocument();
  });

  it("turning it on names the template and fills in the colours it lacks", async () => {
    const onUpdate = await openWith();
    fireEvent.click(toggle() as HTMLElement);

    expect(onUpdate).toHaveBeenCalledWith({
      media: BLACK_AND_WHITE,
      etsy: { variation_images: "flat-lay-01" },
    });
  });

  it("turning it off clears the field and leaves the media alone", async () => {
    const onUpdate = await openWith({ media: BLACK_AND_WHITE, ...swatches });
    fireEvent.click(toggle() as HTMLElement);

    expect(onUpdate).toHaveBeenCalledWith({ etsy: { variation_images: null } });
  });

  it("reports which colours the chosen template still cannot supply a swatch for", async () => {
    await openWith(swatches);

    expect(screen.getByText("1 of 2 covered")).toBeInTheDocument();
    expect(screen.getByText(/white has no image here/)).toBeInTheDocument();
  });

  it("marks the reel tiles that supply a swatch", () => {
    const { container } = renderTab(
      {
        colors: ["black"],
        media: [flatLay("black"), { template: "sizing-chart", colour: null }],
        ...swatches,
      },
      { templates: [summary({ name: "flat-lay-01", colours: ["black", "white", "moss"] })] },
    );

    expect(container.querySelectorAll(".rtile__swatch")).toHaveLength(1);
  });
});

describe("ImagesTab's shared images (common-media/)", () => {
  const SHARED = [sharedFile("size-guide.png"), sharedFile("care-instructions.png")];

  function renderShared(over: Partial<ListingDetail> = {}) {
    fakeListings().listCommonMedia.mockResolvedValue(SHARED);
    return renderTab(over).onUpdate;
  }

  async function clickFile(name: string) {
    fireEvent.click(await screen.findByRole("button", { name }));
  }

  it("browses templates until you ask for files", async () => {
    renderShared();
    await screen.findByText("flat-lay-01");
    expect(screen.queryByText("size-guide.png")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Files" }));

    expect(await screen.findByText("size-guide.png")).toBeInTheDocument();
    expect(screen.queryByText("flat-lay-01")).not.toBeInTheDocument();
  });

  it("adds one as the workspace-rooted ref a listing stores", async () => {
    /* `media:` holds these as a plain string ref (ADR-0046), not as a
       {template, colour} entry. */
    const onUpdate = renderShared();
    await openFiles();
    await clickFile("size-guide.png");

    expect(onUpdate).toHaveBeenCalledWith({ media: ["common-media/size-guide.png"] });
  });

  it("takes one back out when it is already in the listing", async () => {
    const onUpdate = renderShared({ media: ["common-media/size-guide.png"] });
    await openFiles();
    await clickFile("size-guide.png");

    expect(onUpdate).toHaveBeenCalledWith({ media: [] });
  });

  it("previews one, naming the file it would upload", async () => {
    renderShared();
    await openFiles();
    fireEvent.mouseEnter(await screen.findByRole("button", { name: "care-instructions.png" }));

    expect(screen.getByAltText("care-instructions")).toHaveAttribute(
      "src",
      "/api/files/common-media/shop/care-instructions.png",
    );
    expect(screen.getByText("common-media/care-instructions.png")).toBeInTheDocument();
  });

  it("draws a shared asset in the reel as a picture, not as its raw path", async () => {
    renderShared({ media: ["common-media/size-guide.png"] });
    await screen.findByText("flat-lay-01");

    const reel = document.querySelector<HTMLElement>(".reel__track");
    if (reel === null) throw new Error("no reel");
    expect(within(reel).getByAltText("size-guide")).toHaveAttribute(
      "src",
      "/api/files/common-media/shop/size-guide.png?thumbnail=1",
    );
  });

  it("searches shared assets by name", async () => {
    renderShared();
    await openFiles();
    fireEvent.change(screen.getByPlaceholderText("Search files…"), {
      target: { value: "care" },
    });

    expect(screen.getByText("care-instructions.png")).toBeInTheDocument();
    expect(screen.queryByText("size-guide.png")).not.toBeInTheDocument();
  });

  it("omits the Shared section when the workspace has no shared media", async () => {
    renderTab({}, { templates: [] });
    await openFiles();
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Shared" })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/Nothing in common-media\//)).not.toBeInTheDocument();
  });
});

describe("ImagesTab's own files (./) and videos", () => {
  const CLOSE_UP = ownFile("close-up.mp4", "video");

  function withFiles(...files: MediaFileSummary[]) {
    return fakeListings().listListingMediaFiles.mockResolvedValue(files);
  }

  async function hover(name: string) {
    fireEvent.mouseEnter(await screen.findByRole("button", { name }));
  }

  const stage = () => document.querySelector(".preview-stage") as HTMLElement;

  it("lists the listing's own files, asked for by the listing's name", async () => {
    const list = withFiles(CLOSE_UP);
    renderTab();
    await openFiles();

    expect(await screen.findByRole("button", { name: "close-up.mp4" })).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith("take-a-hike");
  });

  it("asks nothing for a draft, which has no directory of its own", async () => {
    renderTab({ name: "" });
    await openFiles();

    expect(screen.queryByRole("group", { name: /This listing/ })).not.toBeInTheDocument();
    expect(fakeListings().listListingMediaFiles).not.toHaveBeenCalled();
  });

  it("puts a first video at position 2, behind the thumbnail", async () => {
    withFiles(CLOSE_UP);
    const { onUpdate } = renderTab({ media: ["a.png", "b.png"] });
    await openFiles();
    fireEvent.click(await screen.findByRole("button", { name: "close-up.mp4" }));

    expect(onUpdate).toHaveBeenCalledWith({ media: ["a.png", "./close-up.mp4", "b.png"] });
  });

  it("writes nothing for a video there is no thumbnail to go behind", async () => {
    withFiles(CLOSE_UP);
    const { onUpdate } = renderTab();
    await openFiles();
    fireEvent.click(await screen.findByRole("button", { name: "close-up.mp4" }));

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("previews a hovered video with a playable <video>, not an <img>", async () => {
    withFiles(CLOSE_UP);
    renderTab({ media: ["a.png", "./close-up.mp4"] });
    await openFiles();
    await hover("close-up.mp4");

    const clip = stage().querySelector("video");
    expect(clip).toHaveAttribute("src", "/api/files/listings/take-a-hike/close-up.mp4");
    expect(clip).toHaveAttribute("controls");
    expect(stage().querySelector("img")).toBeNull();
  });

  it("starts another clip afresh rather than reusing the one playing", async () => {
    withFiles(CLOSE_UP, ownFile("wide.mp4", "video"));
    renderTab();
    await openFiles();
    await hover("close-up.mp4");
    const first = stage().querySelector("video");

    await hover("wide.mp4");

    const second = stage().querySelector("video");
    expect(second).toHaveAttribute("src", "/api/files/listings/take-a-hike/wide.mp4");
    expect(second).not.toBe(first);
  });

  it("goes back to an <img> when an image is hovered after a video", async () => {
    withFiles(CLOSE_UP, ownFile("back.png"));
    renderTab();
    await openFiles();
    await hover("close-up.mp4");
    await hover("back.png");

    expect(stage().querySelector("video")).toBeNull();
    expect(stage().querySelector("img")).toHaveAttribute(
      "src",
      "/api/files/listings/take-a-hike/back.png",
    );
  });

  it("shows the focused video's own notes under the preview -- Etsy strips its sound", async () => {
    withFiles(CLOSE_UP);
    const note =
      "./close-up.mp4 has a sound track; Etsy strips the sound, so buyers see it silent.";
    renderTab({
      media: ["a.png", "./close-up.mp4"],
      issues: [
        {
          severity: "info",
          tab: "images",
          where: "Listing Images › ./close-up.mp4",
          message: note,
        },
        { severity: "warn", tab: "images", where: "Listing Images › a.png", message: "other" },
      ],
    });
    await openFiles();
    await hover("close-up.mp4");

    const foot = document.querySelector(".preview-foot") as HTMLElement;
    expect(foot).toHaveTextContent(note);
    expect(foot).not.toHaveTextContent("other");
  });

  it("puts a clicked video from the reel on the stage as a playable clip", async () => {
    withFiles(CLOSE_UP);
    const { container } = renderTab({ media: ["a.png", "./close-up.mp4"] });
    // The tile previews only once the file list says the clip is on disk.
    await waitFor(() => expect(fakeListings().listListingMediaFiles).toHaveBeenCalled());

    await waitFor(() => {
      fireEvent.click(document.querySelectorAll(".rtile__face")[1] as HTMLElement);
      expect(container.querySelector(".preview-stage video")).toHaveAttribute("controls");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says so when the listing's files cannot be loaded", async () => {
    fakeListings().listListingMediaFiles.mockResolvedValue(refusal(422, "boom"));
    renderTab({}, { templates: [] });

    expect(await screen.findByText("failed to load this listing's files")).toBeInTheDocument();
  });
});

describe("ImagesTab's search", () => {
  it("filters templates by the search box", async () => {
    renderTab({}, { templates: [FLAT_LAY, summary({ name: "detail-chest" })] });
    await screen.findByText("flat-lay-01");

    fireEvent.change(screen.getByRole("combobox", { name: /Search templates/ }), {
      target: { value: "detail" },
    });
    expect(screen.queryByText("flat-lay-01")).not.toBeInTheDocument();
    expect(screen.getByText("detail-chest")).toBeInTheDocument();
  });
});

describe("ImagesTab's full-size carousel", () => {
  const REEL: Partial<ListingDetail> = {
    design: { default: "designs/take-a-hike.png" },
    design_content_hash: "abc123",
    colors: ["black", "white"],
    media: [...BLACK_AND_WHITE, "common-media/size-guide.png"],
  };

  const renderReel = (options: TabOptions = {}) => renderTab(REEL, options);

  /** The reel tile for a media entry. The pane and each tile draw the same
   * picture with the same alt text, and the tile is the first of them. */
  async function tile(alt: string): Promise<HTMLElement> {
    const [first] = await screen.findAllByAltText(alt);
    if (first === undefined) throw new Error(`no tile for ${alt}`);
    return first;
  }

  /** The preview pane's own image. Queried by class rather than by role: the
   * pane and each reel tile draw the same picture with the same alt text, and
   * the difference between them is which one is the big one. */
  function previewImage(container: HTMLElement): HTMLImageElement {
    const img = container.querySelector(".preview-stage__open img");
    if (img === null) throw new Error("the preview pane is showing nothing");
    return img as HTMLImageElement;
  }

  const clickStage = (container: HTMLElement) =>
    fireEvent.click(container.querySelector(".preview-stage__open") as HTMLElement);

  it("previews the real render at full size, not a 160px thumbnail", async () => {
    const { container } = renderReel();
    fireEvent.click(await tile("flat-lay-01 · black"));

    // `scene-preview` is the real pipeline at the photo's own resolution,
    // each layer resolved from the saved listing (A35); `thumbnail` is a
    // 160px picture to pick out of a list.
    expect(previewImage(container)).toHaveAttribute(
      "src",
      "/api/listings/take-a-hike/scene-preview?template=flat-lay-01&colour=black&v=abc123",
    );
  });

  it("previews a multi-colour scene of a light/dark listing through the same resolver", async () => {
    /* Spec, *Previews*: every generated scene shows the file each depicted
       colour resolves to, a scene with several colours included -- so a
       light/dark pair is never the bare photo. */
    const { container } = renderTab(
      {
        design: { "on-light": "designs/dark-ink.png", "on-dark": "designs/light-ink.png" },
        design_content_hash: "pair",
        media: [{ template: "colour-chart-01" }],
      },
      { templates: [summary({ name: "colour-chart-01", kind: "multiple", colours: [] })] },
    );
    fireEvent.click(await tile("colour-chart-01"));

    expect(previewImage(container)).toHaveAttribute(
      "src",
      "/api/listings/take-a-hike/scene-preview?template=colour-chart-01&v=pair",
    );
  });

  it("previews a listing template with its preview design and lists its own files", async () => {
    /* UI doc §3: the tab is the listing's, unchanged; what differs is the
       artwork it composites and whose `./` files it offers. */
    const own = fakeListingTemplates().listListingTemplateMediaFiles.mockResolvedValue([]);
    const { container } = renderTab(
      { ...REEL, name: "heavyweight-tee", design: {} },
      {
        artwork: { testDesign: "bundled-grid" },
        owner: { kind: "listing-template", name: "heavyweight-tee" },
      },
    );
    fireEvent.click(await tile("flat-lay-01 · black"));

    expect(previewImage(container)).toHaveAttribute(
      "src",
      "/api/templates/flat-lay-01/design-preview?test_design=bundled-grid&colour=black",
    );
    expect(own).toHaveBeenCalledWith("heavyweight-tee");
    expect(fakeListings().listListingMediaFiles).not.toHaveBeenCalled();
  });

  it("does not label the stage or overlay the colour name on it", async () => {
    /* Aligns the photo with the locator on the left; the colour is already
       in the image's alt and the locator chip that pointed here. */
    const { container } = renderReel();
    fireEvent.click(await tile("flat-lay-01 · black"));
    expect(previewImage(container)).toBeTruthy();
    expect(screen.queryByText(/^Preview$/)).not.toBeInTheDocument();
    expect(container.querySelector(".preview-stage__tag")).toBeNull();
  });

  /** Point the stage at a tile, then click the stage: the only way into the
   * carousel. */
  async function openAt(alt: string, container: HTMLElement) {
    fireEvent.click(await tile(alt));
    clickStage(container);
  }

  it("previews a tile on click without opening the carousel", async () => {
    const { container } = renderReel();
    fireEvent.click(await tile("flat-lay-01 · white"));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(previewImage(container).getAttribute("src")).toContain("colour=white");
  });

  it("leaves the preview alone when a tile is only hovered", async () => {
    const { container } = renderReel();
    fireEvent.click(await tile("flat-lay-01 · black"));
    fireEvent.mouseEnter(await tile("flat-lay-01 · white"));

    expect(previewImage(container).getAttribute("src")).toContain("colour=black");
  });

  it("opens the whole reel when the stage is clicked, at what it shows", async () => {
    const { container } = renderReel();
    await openAt("flat-lay-01 · white", container);

    expect(screen.getByRole("dialog")).toHaveAccessibleName("flat-lay-01 · white, preview 2 of 3");
  });

  it("steps through the reel with the arrow keys", async () => {
    const { container } = renderReel();
    await openAt("flat-lay-01 · black", container);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("dialog")).toHaveAccessibleName("flat-lay-01 · white, preview 2 of 3");
  });

  it("shows a shared asset at its own size in the carousel too", async () => {
    fakeListings().listCommonMedia.mockResolvedValue([sharedFile("size-guide.png")]);
    const { container } = renderReel();
    // The tile previews only once the shared list says the file is there.
    const sizeGuide = await tile("size-guide");
    await waitFor(() => {
      fireEvent.click(sizeGuide);
      expect(container.querySelector(".preview-stage__open")).not.toBeNull();
    });
    clickStage(container);

    expect(screen.getByRole("dialog")).toHaveAccessibleName("size-guide, preview 3 of 3");
    const stage = screen.getByRole("dialog").querySelector(".lightbox__image");
    expect(stage).toHaveAttribute("src", "/api/files/common-media/shop/size-guide.png");
  });

  it("removing a tile does not also open the one that slides into its place", async () => {
    const { onUpdate } = renderReel();
    fireEvent.click(await screen.findByRole("button", { name: "Remove flat-lay-01 · black" }));

    expect(onUpdate).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("clicking a preview of something not in the listing opens nothing", async () => {
    /* There is no carousel position for it -- adding it first is one click
       away, and is what the pane's own button is for. */
    const { container } = renderReel({ templates: [FLAT_LAY, summary({ name: "detail-chest" })] });

    fireEvent.mouseEnter(await screen.findByText("detail-chest"));
    clickStage(container);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("ImagesTab before any colours are chosen", () => {
  it("says to pick colours first rather than offering a colourless entry", async () => {
    const { onUpdate } = renderTab({ colors: [], media: [] });
    await openTemplate();

    expect(screen.getByText("Pick colours on Variants first.")).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("ImagesTab after a refresh", () => {
  /** Hovers the black chip on a fresh tab, then leaves it, as a refresh does. */
  async function hoverBlackThenLeave(over: Partial<ListingDetail> = {}) {
    const first = renderTab(over);
    await openTemplate();
    fireEvent.mouseEnter(button("black"));
    return first;
  }

  it("comes back to the template colour on the stage", async () => {
    const first = await hoverBlackThenLeave();
    expect(await screen.findByAltText("flat-lay-01 · black")).toBeInTheDocument();
    first.unmount();

    renderTab();

    expect(await screen.findByAltText("flat-lay-01 · black")).toBeInTheDocument();
    // The template it was expanded on, too: the chip is still there to hover.
    expect(button("black")).toBeInTheDocument();
  });

  it("comes back to a file, on the Files half of the locator", async () => {
    fakeListings().listCommonMedia.mockResolvedValue([sharedFile("sizing.png")]);
    const first = renderTab({}, { templates: [] });
    fireEvent.click(screen.getByRole("tab", { name: "Files" }));
    fireEvent.mouseEnter(await screen.findByRole("button", { name: "sizing.png" }));
    first.unmount();

    renderTab({}, { templates: [] });

    expect(await screen.findByAltText("sizing")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Files" })).toHaveAttribute("aria-selected", "true");
  });

  it("leaves the stage empty when the picture has gone since", async () => {
    sessionStorage.setItem(
      "editor-view:listing:take-a-hike:focus",
      JSON.stringify({ kind: "file", ref: "common-media/gone.png" }),
    );

    renderTab({ name: "take-a-hike" }, { templates: [] });

    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());
    expect(screen.getByText("Point at something on the left")).toBeInTheDocument();
  });

  it("remembers nothing for an unnamed draft", async () => {
    (await hoverBlackThenLeave({ name: "" })).unmount();

    renderTab({ name: "" });

    await screen.findByText("flat-lay-01");
    expect(screen.getByText("Point at something on the left")).toBeInTheDocument();
  });
});

/** A selected chip opens a menu instead of removing (interactions, *The gallery strip*). */
describe("ImagesTab's chip menu", () => {
  const menuItem = (name: string | RegExp) => screen.getByRole("menuitem", { name });

  it("opens on a selected chip and removes nothing", async () => {
    const { onUpdate } = renderTab({ media: BLACK_AND_WHITE });
    await openTemplate();
    fireEvent.click(button("black"));

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("adds another image in that colour at the end of the gallery", async () => {
    const { onUpdate } = renderTab({ media: BLACK_AND_WHITE });
    await openTemplate();
    fireEvent.click(button("black"));
    fireEvent.click(menuItem("Add another black image"));

    expect(onUpdate).toHaveBeenCalledWith({ media: [...BLACK_AND_WHITE, flatLay("black")] });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("can't add another at Etsy's 20-image limit, and says why", async () => {
    const media = [
      flatLay("black"),
      ...Array.from({ length: 19 }, (_, i) => `common-media/${i}.png`),
    ];
    renderTab({ media });
    await openTemplate();
    fireEvent.click(button("black"));

    const add = menuItem("Add another black image");
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute("title", expect.stringContaining("20-image limit"));
  });

  it("removes the colour's one image straight away", async () => {
    const { onUpdate } = renderTab({ media: BLACK_AND_WHITE });
    await openTemplate();
    fireEvent.click(button("black"));
    fireEvent.click(menuItem("Remove"));

    expect(onUpdate).toHaveBeenCalledWith({ media: [flatLay("white")] });
  });

  it("asks which one to remove when the colour has several", async () => {
    const plain = { id: "a", ...flatLay("black") };
    const overlaid = {
      id: "b",
      ...flatLay("black"),
      overlays: [
        {
          type: "polaroid" as const,
          image: { ref: "common-media/dog.png" },
          caption: "",
          corner: "bottom-right" as const,
        },
      ],
    };
    const { onUpdate } = renderTab({ media: [plain, flatLay("white"), overlaid] });
    await openTemplate();
    fireEvent.click(button("black ·2"));
    fireEvent.click(menuItem("Remove…"));

    const list = screen.getByRole("group", { name: "Which black image to remove" });
    expect(within(list).getByRole("menuitem", { name: /plain.*Image 1/ })).toBeInTheDocument();
    fireEvent.click(
      within(list).getByRole("menuitem", { name: /with Polaroid · bottom right.*Image 3/ }),
    );

    expect(onUpdate).toHaveBeenCalledWith({ media: [plain, flatLay("white")] });
  });

  it("counts a colour's images on its chip past one", async () => {
    renderTab({ colors: ["black", "white"], media: [...BLACK_AND_WHITE, flatLay("black")] });
    await openTemplate();

    expect(button("black ·2")).toBeInTheDocument();
    expect(button("white")).toBeInTheDocument();
  });

  it("closes on Escape", async () => {
    renderTab({ media: BLACK_AND_WHITE });
    await openTemplate();
    fireEvent.click(button("black"));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
