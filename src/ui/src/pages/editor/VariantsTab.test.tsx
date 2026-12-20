import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { fakeCalibrator } from "../../test/calibrator";
import { delivered } from "../../test/api";
import type { GarmentProfileSummary, ListingDetail, TemplateSummary } from "../../types";
import { listingDetail, fakeListings } from "../../test/listings";
import { deferred } from "../../test/helpers";
import { drag, onPhone } from "../../test/touch";
import { VariantsTab as VariantsTabView } from "./VariantsTab";

type ShellProps = Omit<ComponentProps<typeof VariantsTabView>, "previewed" | "onPreview">;

/** The previewed colour is the shell's state, so the strip's own-design line
 * can preview a colour too; this stands in for the shell. */
function VariantsTab(props: ShellProps) {
  const [previewed, setPreviewed] = useState<string | null>(null);
  return <VariantsTabView {...props} previewed={previewed} onPreview={setPreviewed} />;
}

function card(container: HTMLElement): HTMLElement {
  const el = container.querySelector(".color-prints");
  if (el === null) throw new Error("no prints card");
  return el as HTMLElement;
}

function template(over: Partial<TemplateSummary> & { name: string }): TemplateSummary {
  return {
    kind: "colour-matrix",
    colours: ["black", "ivory"],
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

const FLAT_LAY = template({ name: "flat-lay-01" });

function profile(
  colors: GarmentProfileSummary["colors"],
  over: Partial<GarmentProfileSummary> = {},
): GarmentProfileSummary {
  return { name: "comfort-colors-1717", sizes: ["S"], colors, color_hex: {}, ...over };
}

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({ design: {}, ...over });
}

type TabOptions = {
  profiles?: GarmentProfileSummary[];
  templates?: TemplateSummary[];
} & Partial<ShellProps>;

/** The tab over `detail(over)`, with `profiles` and `templates` as the server's lists. */
function renderTab(over: Partial<ListingDetail> = {}, options: TabOptions = {}) {
  const { profiles, templates, ...props } = options;
  if (profiles !== undefined) {
    fakeListings().listGarmentProfiles.mockResolvedValue(profiles);
  }
  if (templates !== undefined) fakeCalibrator().listTemplates.mockResolvedValue(templates);
  const onUpdate = vi.fn();
  const view = render(<VariantsTab detail={detail(over)} onUpdate={onUpdate} {...props} />);
  return { ...view, onUpdate };
}

const toggle = async (colour: string) =>
  fireEvent.click(await screen.findByRole("switch", { name: colour }));
const previewColour = async (colour: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Preview ${colour}` }));

beforeEach(() => {
  fakeCalibrator().listTemplates.mockResolvedValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("VariantsTab's preview", () => {
  const PROFILES = [
    profile({ black: "dark", ivory: "light" }, { preview_template: "flat-lay-01" }),
  ];
  const SAVED = { design: { default: "designs/take-a-hike.png" }, design_content_hash: "abc123" };

  function renderWithFlatLay(over: Partial<ListingDetail> = {}) {
    return renderTab(
      // Preview is the garment profile's colour-matrix, not a media:
      // entry -- a new listing has not picked listing images yet.
      { colors: ["black", "ivory"], media: [], ...over },
      { profiles: PROFILES, templates: [FLAT_LAY] },
    );
  }

  const stage = (colour = "black") => screen.findByAltText(`${colour} on flat-lay-01`);
  const photo = (colour = "black") => `/api/files/templates/flat-lay-01/${colour}`;
  const scene = (colour: string, v: string) =>
    `/api/listings/take-a-hike/scene-preview?template=flat-lay-01&colour=${colour}&scale=editor&v=${v}`;

  it("previews the first enabled colour's real photo", async () => {
    renderWithFlatLay();
    expect(await stage()).toHaveAttribute("src", photo());
  });

  it("does not wait for the templates list before using preview_template", async () => {
    /* A new listing has no media:, and GET /api/templates can lag (it
       measures every photo). Preview is the garment profile's field; the
       list is only consulted to refuse a non-colour-matrix name. */
    fakeCalibrator().listTemplates.mockReturnValue(new Promise(() => undefined));
    renderTab({ colors: ["black", "ivory"], media: [] }, { profiles: PROFILES });
    expect(await stage()).toHaveAttribute("src", photo());
  });

  it("does not label the stage or overlay the colour name on it", async () => {
    /* The left column's fieldset already starts at the top of the grid; a
       "Preview" heading above the photo pushed the stage down, and the
       colour is in the image's alt (and the selected row) already. */
    const { container } = renderWithFlatLay();
    await stage();
    expect(screen.queryByText(/^Preview$/)).not.toBeInTheDocument();
    expect(container.querySelector(".preview-stage__tag")).toBeNull();
  });

  it("renders the saved listing's scene, keyed by its saved design", async () => {
    renderWithFlatLay(SAVED);
    expect(await stage()).toHaveAttribute("src", scene("black", "abc123"));
  });

  it("preloads other colours' stage pictures, so clicking through colours does not wait", async () => {
    /* Each colour is rendered at editor scale; fetching the other colours into
       the browser's cache while the seller looks at the first means the next
       click is a local decode without duplicating the active colour's request. */
    const server = globalThis.fetch;
    const preloaded: string[] = [];
    // The client's own requests (a `Request`) still go to the fake server.
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input !== "string") return server(input, init);
      preloaded.push(input);
      return Promise.resolve(new Response("webp"));
    });
    onTestFinished(() => void vi.unstubAllGlobals());
    renderWithFlatLay({ ...SAVED, design_content_hash: "abc" });

    await waitFor(() => expect(preloaded).toHaveLength(1));
    expect(preloaded).toEqual([scene("ivory", "abc")]);
  });

  it("asks for each colour's scene, so a light/dark pair is never a bare photo", async () => {
    /* Spec, *Previews*: the stage must not fall back to a bare garment just
       because the listing has two base files. The server resolves each
       colour's file; the URL only names the colour. */
    renderWithFlatLay({
      design: { "on-light": "designs/dark-ink.png", "on-dark": "designs/light-ink.png" },
      design_content_hash: "pair",
    });
    expect(await stage()).toHaveAttribute("src", scene("black", "pair"));

    await previewColour("ivory");

    expect(await stage("ivory")).toHaveAttribute("src", scene("ivory", "pair"));
  });

  it("shows the bare photo for an unnamed draft, which has no saved listing", async () => {
    renderWithFlatLay({ ...SAVED, name: "" });
    expect(await stage()).toHaveAttribute("src", photo());
  });

  it("shows a swatch dot sampled off the preview template", async () => {
    fakeCalibrator().getTemplateSwatch.mockResolvedValue("#112233");
    const { container } = renderWithFlatLay();
    await stage();
    const dot = await waitFor(() => {
      const el = container.querySelector(".color-row__swatch");
      if (el === null) throw new Error("no swatch dot yet");
      return el;
    });
    expect(dot).toHaveStyle({ background: "#112233" });
  });

  it("previews whichever colour was clicked", async () => {
    renderWithFlatLay();
    await stage();

    await previewColour("ivory");

    expect(await stage("ivory")).toHaveAttribute("src", photo("ivory"));
  });

  it("marks exactly one colour row as the previewed one", async () => {
    const { container } = renderWithFlatLay();
    await stage();
    expect(container.querySelectorAll(".color-row--selected")).toHaveLength(1);

    await previewColour("ivory");
    expect(container.querySelectorAll(".color-row--selected")).toHaveLength(1);
  });

  it("dims a colour the listing has switched off rather than hiding it", async () => {
    const { container } = renderWithFlatLay({ colors: ["black"] });
    await screen.findByText("ivory");

    const ivoryRow = screen.getByText("ivory").closest(".color-row");
    expect(ivoryRow).toHaveClass("color-row--off");
    expect(container.querySelector(".color-row--selected")).not.toHaveClass("color-row--off");
  });

  it("explains itself when the garment profile names no colour-matrix preview", async () => {
    renderTab(
      { colors: ["black"], media: [{ template: "flat-lay-01", colour: "black" }] },
      { profiles: [profile({ black: "dark" }, { preview_template: null })], templates: [FLAT_LAY] },
    );

    expect(
      await screen.findByText(/Set preview_template on the garment profile/),
    ).toBeInTheDocument();
    // media: still names a colour-matrix -- guessing from it is what made
    // preview wait on the Images tab.
    expect(screen.queryByAltText("black on flat-lay-01")).not.toBeInTheDocument();
  });

  it("ignores a preview_template that is not colour-matrix", async () => {
    renderTab(
      { colors: ["black"] },
      {
        profiles: [profile({ black: "dark" }, { preview_template: "colour-chart-01" })],
        templates: [template({ name: "colour-chart-01", kind: "multiple", colours: [] })],
      },
    );
    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());
    await delivered();

    expect(screen.getByText(/Set preview_template on the garment profile/)).toBeInTheDocument();
  });
});

describe("VariantsTab", () => {
  const BLACK = [profile({ black: "dark" })];
  const BLACK_WHITE = [profile({ black: "dark", white: "light" })];

  it("shows the garment profile's sizes once profiles load", async () => {
    renderTab({}, { profiles: [profile({ black: "dark" }, { sizes: ["S", "M", "L"] })] });
    await screen.findByText("S");
    expect(screen.getByText("M")).toBeInTheDocument();
    expect(screen.getByText("L")).toBeInTheDocument();
  });

  it("lists every colour the profile classifies, with its light/dark badge", async () => {
    renderTab({ colors: ["black"] }, { profiles: BLACK_WHITE });

    await screen.findByText("black");
    for (const text of ["white", "dark", "light"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("keeps a colour the listing enables even if the profile doesn't classify it", async () => {
    renderTab({ colors: ["forest"] }, { profiles: [profile({})] });
    expect(await screen.findByText("forest")).toBeInTheDocument();
  });

  it.each([
    {
      what: "toggling a colour off removes it from colors",
      flip: "black",
      profiles: BLACK,
      colors: [] as string[],
    },
    {
      what: "toggling a colour on adds it to colors",
      flip: "white",
      profiles: BLACK_WHITE,
      colors: ["black", "white"],
    },
  ])("$what", async ({ flip, profiles, colors }) => {
    const { onUpdate } = renderTab({ colors: ["black"] }, { profiles });
    await toggle(flip);
    expect(onUpdate).toHaveBeenCalledWith({ colors });
  });

  it("dropping a colour also drops the mockups that referenced it", async () => {
    /* The bug this fixes: sending `colors` alone failed `listing.yaml`'s own
       validator server-side, which answers 200 with the listing *unchanged* --
       so the switch snapped straight back on. */
    const { onUpdate } = renderTab(
      {
        colors: ["black", "white"],
        media: [
          { template: "flat-lay-01", colour: "black" },
          { template: "flat-lay-01", colour: "white" },
          "common-media/size-guide.png",
        ],
        design: { default: "designs/a.png", white: "designs/w.png" },
        price_overrides: { white: { S: "399 NOK" } },
      },
      { profiles: BLACK_WHITE },
    );

    await toggle("white");

    expect(onUpdate).toHaveBeenCalledWith({
      colors: ["black"],
      media: [{ template: "flat-lay-01", colour: "black" }, "common-media/size-guide.png"],
      design: { default: "designs/a.png" },
      price_overrides: {},
    });
  });

  it("leaves the colour-keyed fields alone when a colour is only added", async () => {
    const { onUpdate } = renderTab(
      { colors: ["black"], media: [{ template: "flat-lay-01", colour: "black" }] },
      { profiles: BLACK_WHITE },
    );

    await toggle("white");
    expect(onUpdate).toHaveBeenCalledWith({ colors: ["black", "white"] });
  });

  it("says so when a colour change threw listing images away", async () => {
    renderTab(
      { colors: ["black", "white"], media: [{ template: "flat-lay-01", colour: "white" }] },
      { profiles: BLACK_WHITE },
    );

    await toggle("white");
    expect(screen.getByText(/Removed 1 listing image/)).toBeInTheDocument();
  });

  it("asks before a colour change deletes an image with layers", async () => {
    const layered = {
      id: "flat-lay-01-white",
      template: "flat-lay-01",
      colour: "white",
      layers: "./layers/flat-lay-01-white.yaml",
    };
    const { onUpdate } = renderTab(
      { colors: ["black", "white"], media: [layered] },
      { profiles: BLACK_WHITE },
    );

    await toggle("white");
    const dialog = screen.getByRole("dialog", { name: "Remove an image with layers?" });
    expect(dialog).toHaveTextContent("flat-lay-01 · white");
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onUpdate).not.toHaveBeenCalled();

    await toggle("white");
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ colors: ["black"], media: [] }),
    );
  });

  describe("the Dark/Light bulk buttons", () => {
    const TONES = [profile({ black: "dark", navy: "dark", white: "light", ivory: "light" })];

    async function clickBulk(colors: string[], button: "Dark" | "Light") {
      const { onUpdate } = renderTab({ colors }, { profiles: TONES });
      fireEvent.click(await screen.findByRole("button", { name: button }));
      return onUpdate;
    }

    it("Dark enables every dark colour and disables the light ones", async () => {
      const onUpdate = await clickBulk(["white", "ivory"], "Dark");
      expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ colors: ["black", "navy"] }));
    });

    it("Light is its exact opposite", async () => {
      const onUpdate = await clickBulk(["black", "navy"], "Light");
      expect(onUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ colors: ["ivory", "white"] }),
      );
    });

    it("leaves colours the profile does not classify out of both", async () => {
      /* Driven by the garment profile, so a colour it has no opinion about is
         neither turned on by Dark nor by Light. */
      const onUpdate = await clickBulk(["forest"], "Dark");
      const patch = onUpdate.mock.calls[0]?.[0] as { colors: string[] };
      expect(patch.colors).not.toContain("forest");
    });

    it("is not offered when no garment profile resolved", async () => {
      renderTab({ colors: ["black"] }, { profiles: [] });
      await screen.findByText("black");
      expect(screen.queryByRole("button", { name: "Dark" })).not.toBeInTheDocument();
    });
  });

  it("picking a garment profile on a new listing leaves every colour off", async () => {
    const { onUpdate } = renderTab(
      { garment_profile: "", colors: [] },
      { profiles: [...BLACK, profile({ black: "dark", white: "light" }, { name: "gildan-5000" })] },
    );

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "gildan-5000" })).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Garment profile"), {
      target: { value: "gildan-5000" },
    });
    expect(onUpdate).toHaveBeenCalledWith({ garment_profile: "gildan-5000", colors: [] });
  });

  it("switching garment profile keeps on the colours the new one also offers", async () => {
    const { onUpdate } = renderTab(
      { garment_profile: "bella-canvas-3001", colors: ["black", "navy"] },
      { profiles: [...BLACK, profile({ black: "dark", white: "light" }, { name: "gildan-5000" })] },
    );

    await waitFor(() =>
      expect(screen.getByRole("option", { name: "gildan-5000" })).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText("Garment profile"), {
      target: { value: "gildan-5000" },
    });
    expect(onUpdate).toHaveBeenCalledWith({ garment_profile: "gildan-5000", colors: ["black"] });
  });

  it("labels the empty garment option instead of rendering a blank one", async () => {
    renderTab({ garment_profile: "", colors: [] }, { profiles: BLACK });
    await waitFor(() => expect(screen.getByText("Select a garment profile…")).toBeInTheDocument());
  });
});

describe("VariantsTab's tone tags and the card under the stage", () => {
  /* Interactions Part 1 §8 and Part 2 §5-§6: every colour row says its tone,
     and the card under the stage says in words which file the previewed
     colour prints and why. A colour's own design has its own block below. */
  const PROFILE = profile(
    { black: "dark", ivory: "light", navy: "dark" },
    { name: "bella-canvas-3001", preview_template: "flat-lay-01" },
  );
  const PAIR = { "on-light": "designs/dark-ink.png", "on-dark": "designs/light-ink.png" };

  async function renderCard(over: Partial<ListingDetail> = {}, first = "black") {
    const onChooseSlot = vi.fn();
    const view = renderTab(
      { garment_profile: "bella-canvas-3001", colors: ["black", "ivory", "navy"], ...over },
      { profiles: [PROFILE], templates: [FLAT_LAY], onChooseSlot },
    );
    await screen.findByText(first);
    return { prints: () => card(view.container), container: view.container, onChooseSlot };
  }

  it("marks a colour the garment profile has no tone for as no tone", async () => {
    await renderCard({ colors: ["black", "heather"] });
    const row = screen.getByText("heather").closest(".color-row");
    expect(row?.querySelector(".tag.tag-dirty")).toHaveTextContent("no tone");
  });

  it("holds the card back until the garment profile loads, lest every colour read as no tone", async () => {
    const profiles = deferred<GarmentProfileSummary[]>();
    fakeListings().listGarmentProfiles.mockReturnValue(profiles.promise);
    const { container } = renderTab({
      garment_profile: "bella-canvas-3001",
      colors: ["black"],
      design: { default: "designs/x.png" },
    });
    await screen.findByText("black");
    expect(container.querySelector(".color-prints")).toBeNull();

    profiles.resolve([PROFILE]);

    await waitFor(() => expect(card(container)).not.toHaveTextContent(/no tone/i));
  });

  it("explains the one design for all shirts", async () => {
    const { prints } = await renderCard({ design: { default: "designs/take-a-hike.png" } });
    expect(prints()).toHaveTextContent("Black prints take-a-hike");
    expect(prints()).toHaveTextContent("Automatic: the one design for all shirts.");
    expect(prints()).toHaveTextContent("Listing Images and Printify use this same file.");
    expect(within(prints()).getByRole("button")).toHaveTextContent("Select different design");
  });

  it("explains a base slot by the profile's tone for the colour", async () => {
    const { prints } = await renderCard({ design: PAIR });
    expect(prints()).toHaveTextContent("Black prints light-ink");
    expect(prints()).toHaveTextContent(
      "Automatic: the design for dark shirts, because bella-canvas-3001 marks black dark.",
    );
    const thumb = prints().querySelector("img");
    expect(thumb).toHaveAttribute("src", "/api/files/designs/shop/light-ink?thumbnail=1");
  });

  it("offers to fill an empty slot the previewed colour needs", async () => {
    const { prints, onChooseSlot } = await renderCard({
      design: { "on-light": null, "on-dark": "designs/light-ink.png" },
    });
    await previewColour("ivory");

    expect(prints()).toHaveTextContent("Ivory has nothing to print");
    expect(prints()).toHaveTextContent(
      "It’s a light shirt, and no design for light shirts is chosen yet.",
    );
    expect(prints()).not.toHaveTextContent("Listing Images and Printify");
    fireEvent.click(
      within(prints()).getByRole("button", { name: "Choose design for light shirts" }),
    );
    expect(onChooseSlot).toHaveBeenCalledWith("light");
  });

  it("says a colour with no tone blocks, names the profile file and offers nothing", async () => {
    const { prints } = await renderCard({ colors: ["heather"], design: PAIR }, "heather");
    expect(prints()).toHaveClass("color-prints--blocked");
    expect(prints()).toHaveTextContent("Heather can’t pick a design yet");
    expect(prints()).toHaveTextContent(
      "The bella-canvas-3001 garment profile doesn’t say whether heather is a light or dark shirt. Mark it in garment-profiles/bella-canvas-3001.yaml — this listing can’t decide it.",
    );
    expect(within(prints()).queryByRole("button")).toBeNull();
  });

  it("asks for a design when there is none", async () => {
    const { prints } = await renderCard({ design: {} });
    expect(prints()).toHaveTextContent("Black has nothing to print");
    expect(prints()).toHaveTextContent("Choose a design above.");
  });

  it("says a colour that is switched off is not sold, instead of a card", async () => {
    const { container } = await renderCard({
      colors: ["black"],
      design: { default: "designs/a.png" },
    });
    await previewColour("ivory");
    expect(container.querySelector(".color-prints")).toBeNull();
    expect(
      screen.getByText("Ivory isn’t sold on this listing. Switch it on to choose what it prints."),
    ).toBeInTheDocument();
  });
});

describe("VariantsTab's colour designs (interactions §5-§7)", () => {
  /* A colour's own design: the row's chip and tag, the picker the chip and
     the card open, and the card's way back to automatic. */
  const PROFILE = profile(
    { black: "dark", ivory: "light", moss: "dark", navy: "dark" },
    { name: "bella-canvas-3001", preview_template: "flat-lay-01" },
  );
  const DARK_INK = "designs/take-a-hike-dark-ink.png";
  const LIGHT_INK = "designs/take-a-hike-light-ink.png";
  const MOSS_SPECIAL = "designs/moss-special.png";
  const PAIR = { "on-light": DARK_INK, "on-dark": LIGHT_INK };
  const LIBRARY = [
    { name: "take-a-hike-dark-ink", file: DARK_INK },
    { name: "take-a-hike-light-ink", file: LIGHT_INK },
    { name: "moss-special", file: MOSS_SPECIAL },
  ];

  function renderDesigns(over: Partial<ListingDetail> = {}) {
    fakeListings().listListingDesigns.mockResolvedValue(LIBRARY);
    fakeCalibrator().getTemplateSwatch.mockImplementation(async (_t, colour) =>
      colour === "moss" ? "#5b6b3a" : "#101010",
    );
    const view = renderTab(
      {
        garment_profile: "bella-canvas-3001",
        colors: ["black", "ivory", "moss", "navy"],
        design: PAIR,
        ...over,
      },
      { profiles: [PROFILE], templates: [FLAT_LAY] },
    );
    return { ...view, prints: () => card(view.container) };
  }

  const row = (colour: string) => {
    const el = screen.getByText(colour).closest(".color-row");
    if (el === null) throw new Error(`no row for ${colour}`);
    return el as HTMLElement;
  };
  const chip = (colour: string) =>
    within(row(colour)).getByRole("button", { name: /Select different/ });
  const picker = (colour: string) => screen.findByRole("dialog", { name: `Design for ${colour}` });

  /** Opens the colour's picker from its row chip, once the rows are there. */
  async function openChip(colour: string) {
    await screen.findByText(colour.toLowerCase());
    fireEvent.click(chip(colour.toLowerCase()));
    return picker(colour);
  }

  it("gives every enabled row a chip of the file it prints, on the colour's swatch", async () => {
    renderDesigns({ colors: ["black", "moss"] });
    await screen.findByText("moss");
    const moss = await within(row("moss")).findByRole("button", {
      name: "Select different design for Moss",
    });
    expect(moss).toHaveAttribute("title", "Select different design");
    expect(moss.querySelector("img")).toHaveAttribute(
      "src",
      "/api/files/designs/shop/take-a-hike-light-ink?thumbnail=1",
    );
    await waitFor(() => expect(moss).toHaveStyle({ background: "#5b6b3a" }));
    expect(within(row("ivory")).queryByRole("button", { name: /Select different/ })).toBeNull();
  });

  it("tags a colour with its own design and rings its chip", async () => {
    renderDesigns({ design: { ...PAIR, moss: MOSS_SPECIAL } });
    await screen.findByText("moss");
    expect(within(row("moss")).getByText("own design")).toHaveClass("tag");
    expect(chip("moss")).toHaveClass("color-row__chip--own");
    expect(chip("moss").querySelector("img")).toHaveAttribute(
      "src",
      "/api/files/designs/shop/moss-special?thumbnail=1",
    );
    expect(within(row("black")).queryByText("own design")).toBeNull();
  });

  it("leaves an empty dashed chip for a colour with nothing to print", async () => {
    renderDesigns({ design: { "on-light": null, "on-dark": LIGHT_INK } });
    await screen.findByText("ivory");
    expect(chip("ivory")).toHaveClass("color-row__chip--empty");
    expect(chip("ivory").querySelector("img")).toBeNull();
  });

  it("offers no chip before the listing has a base design to sit beside", async () => {
    /* A colour key without a base key is a malformed write (spec: *Saving,
       blockers and warnings*), so the base design comes first. */
    const { prints } = renderDesigns({ design: {} });
    await screen.findByText("moss");
    expect(screen.queryByRole("button", { name: /Select different/ })).toBeNull();
    expect(within(prints()).queryByRole("button")).toBeNull();
  });

  it("opens the colour's picker from its chip, naming who else is unaffected", async () => {
    renderDesigns();
    const dialog = await openChip("Moss");
    expect(dialog).toHaveTextContent(
      "Only Moss changes. Black and Navy keep the design for dark shirts.",
    );
    const current = await within(dialog).findByRole("button", { name: /take-a-hike-light-ink/ });
    expect(current).toHaveTextContent("Current");
    await waitFor(() =>
      expect(current.querySelector(".design-tile")).toHaveStyle({ background: "#5b6b3a" }),
    );
  });

  it("names the design for all shirts in the hint while linked", async () => {
    renderDesigns({ colors: ["black", "moss"], design: { default: DARK_INK } });
    expect(await openChip("Moss")).toHaveTextContent(
      "Only Moss changes. Black keeps the design for all shirts.",
    );
  });

  it("writes the pick as the colour's own design and previews that colour", async () => {
    const { onUpdate } = renderDesigns();
    const dialog = await openChip("Moss");
    fireEvent.click(await within(dialog).findByRole("button", { name: /moss-special/ }));

    expect(onUpdate).toHaveBeenCalledWith({ design: { ...PAIR, moss: MOSS_SPECIAL } });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row("moss")).toHaveClass("color-row--selected");
  });

  it("offers Select different design on the card of an automatic colour", async () => {
    const { prints } = renderDesigns();
    await screen.findByText("black");
    fireEvent.click(within(prints()).getByRole("button", { name: "Select different design" }));
    expect(await picker("Black")).toBeInTheDocument();
  });

  it("offers an empty slot's colour its own design beside filling the slot", async () => {
    const { prints } = renderDesigns({ design: { "on-light": null, "on-dark": LIGHT_INK } });
    await previewColour("ivory");
    fireEvent.click(
      within(prints()).getByRole("button", { name: "Select different design for Ivory" }),
    );
    expect(await picker("Ivory")).toBeInTheDocument();
  });

  it("explains a colour's own design and what automatic would print", async () => {
    const { prints } = renderDesigns({ design: { ...PAIR, moss: MOSS_SPECIAL } });
    await previewColour("moss");
    expect(prints()).toHaveTextContent("Moss prints moss-special");
    expect(prints()).toHaveTextContent(
      "Its own design, for Moss only. Back on automatic it would print take-a-hike-light-ink, the design for dark shirts.",
    );
    fireEvent.click(within(prints()).getByRole("button", { name: "Change" }));
    expect(await picker("Moss")).toBeInTheDocument();
  });

  it("says what automatic would print while linked", async () => {
    const { prints } = renderDesigns({ design: { default: DARK_INK, moss: MOSS_SPECIAL } });
    await previewColour("moss");
    expect(prints()).toHaveTextContent(
      "Its own design, for Moss only. Back on automatic it would print take-a-hike-dark-ink.",
    );
  });

  it.each([
    {
      mode: "a light/dark pair",
      design: { "on-light": DARK_INK, "on-dark": null, moss: MOSS_SPECIAL },
      left: { "on-light": DARK_INK, "on-dark": null },
    },
    {
      mode: "one design for all shirts",
      design: { default: DARK_INK, moss: MOSS_SPECIAL },
      left: { default: DARK_INK },
    },
  ])("returns a colour to automatic by removing its key, in $mode", async ({ design, left }) => {
    const { prints, onUpdate } = renderDesigns({ design });
    await previewColour("moss");
    fireEvent.click(within(prints()).getByRole("button", { name: "Use automatic design" }));
    expect(onUpdate).toHaveBeenCalledWith({ design: left });
  });
});

describe("VariantsTab on a phone: the colour slideshow (spec R7)", () => {
  /* Interactions, *Variants*, as the seller's review of the prototype laid it out: the slide
     at the top, with the colour filter above it and a rail of every colour under it, a frosted
     bar over the photo naming the colour, then the shirt, its sizes and the shade buttons as
     phone rows. The rail is the one colour picker: a tap shows a colour, a tap on the colour
     shown puts it on or off sale. Plan P1: phone only. */
  const PROFILE = profile(
    { black: "dark", ivory: "light", navy: "dark" },
    { preview_template: "flat-lay-01" },
  );

  beforeEach(() => onPhone({ reducedMotion: true }));
  afterEach(() => void vi.unstubAllGlobals());

  function renderPhone(over: Partial<ListingDetail> = {}, profiles = [PROFILE]) {
    return renderTab(
      { colors: ["black", "ivory"], media: [], ...over },
      { profiles, templates: [FLAT_LAY] },
    );
  }

  const slide = (colour: string) =>
    screen.findByRole("group", { name: new RegExp(`^${colour}, \\d+ of \\d+$`) });
  const rail = () => screen.getByRole("group", { name: "Every colour" });
  const filter = (name: string) =>
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Show colours" })).getByRole("radio", {
        name,
      }),
    );

  it("shows one slide per colour, in order, each with its picture", async () => {
    const { container } = renderPhone();
    const first = await slide("black");
    expect(first).toHaveAccessibleName("black, 1 of 3");
    expect(within(first).getByAltText("black on flat-lay-01")).toBeInTheDocument();
    // The slideshow replaces the colour rows and the sticky stage.
    expect(container.querySelector(".color-row")).toBeNull();
    expect(screen.getByText("1 / 3 · tap black again to take it off sale")).toBeInTheDocument();

    act(() => drag(first, [300, 100], [100, 100]));
    const second = await slide("ivory");
    expect(second).toHaveAccessibleName("ivory, 2 of 3");
    expect(within(second).getByAltText("ivory on flat-lay-01")).toBeInTheDocument();
  });

  it("lays every colour out at once, so showing one never scrolls the rail", async () => {
    const scrollTo = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollTo", {
      value: scrollTo,
      configurable: true,
    });
    renderPhone();
    await slide("black");
    fireEvent.click(within(rail()).getByRole("button", { name: "navy, not on sale" }));
    await slide("navy");
    expect(scrollTo).not.toHaveBeenCalled();
    expect(rail()).toHaveClass("grid");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
  });

  it("draws a colour off sale in its full shade, the tick alone marking the ones on sale", async () => {
    renderPhone();
    await slide("black");
    const navy = within(rail()).getByRole("button", { name: "navy, not on sale" });
    expect(navy.querySelector(".color-row__swatch")).not.toHaveClass("opacity-45");
    expect(navy.querySelector("svg")).toBeNull();
    const black = within(rail()).getByRole("button", { name: "black, on sale" });
    expect(black.querySelector("svg")).not.toBeNull();
  });

  it("shows a tapped colour, then puts it on sale on a second tap", async () => {
    const { onUpdate } = renderPhone();
    await slide("black");
    fireEvent.click(within(rail()).getByRole("button", { name: "navy, not on sale" }));
    const navy = await slide("navy");
    // Nothing sits over the photo: the line over the rail says what a second tap does.
    expect(within(navy).queryByText("Not on sale")).toBeNull();
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("3 / 3 · tap navy again to put it on sale")).toBeInTheDocument();
    // The rail is the one switch.
    expect(screen.queryByRole("switch")).toBeNull();

    fireEvent.click(within(rail()).getByRole("button", { name: "navy, not on sale" }));

    expect(onUpdate).toHaveBeenCalledWith({ colors: ["black", "ivory", "navy"] });
  });

  it("leaves out the desktop's hint to switch on a colour that isn't sold", async () => {
    renderPhone();
    await slide("black");
    fireEvent.click(within(rail()).getByRole("button", { name: "navy, not on sale" }));
    await slide("navy");
    expect(screen.queryByText(/Switch it on to choose what it prints/)).toBeNull();
  });

  it("takes the colour shown off sale from its swatch", async () => {
    const { onUpdate } = renderPhone();
    await slide("black");

    fireEvent.click(within(rail()).getByRole("button", { name: "black, on sale" }));

    expect(onUpdate).toHaveBeenCalledWith({ colors: ["ivory"] });
  });

  it("rails every colour under the slide, marks the ones on sale and the one shown", async () => {
    renderPhone();
    await slide("black");
    const swatches = within(rail()).getAllByRole("button");
    expect(swatches.map((swatch) => swatch.getAttribute("aria-label"))).toEqual([
      "black, on sale",
      "ivory, on sale",
      "navy, not on sale",
    ]);
    expect(swatches.map((swatch) => swatch.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      "false",
    ]);
    expect(swatches[0]).toHaveAttribute("aria-current", "true");

    fireEvent.click(swatches[2] as HTMLElement);

    expect(await slide("navy")).toHaveAccessibleName("navy, 3 of 3");
    expect(swatches[2]).toHaveAttribute("aria-current", "true");
    expect(swatches[0]).not.toHaveAttribute("aria-current");
  });

  it("counts the colours on sale in the filter, with no second list of them", async () => {
    renderPhone({ colors: ["navy", "black"] });
    await slide("navy");
    expect(screen.getByRole("radio", { name: "On 2" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "All 3" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^On sale/ })).toBeNull();
  });

  it("filters the slides and the rail to dark, light or on-sale colours", async () => {
    renderPhone();
    await slide("black");
    const options = within(screen.getByRole("radiogroup", { name: "Show colours" }))
      .getAllByRole("radio")
      .map((option) => option.textContent);
    expect(options).toEqual(["All 3", "Dark", "Light", "On 2"]);

    filter("Dark");
    expect(await slide("black")).toHaveAccessibleName("black, 1 of 2");
    expect(within(rail()).getAllByRole("button")).toHaveLength(2);

    // The shown colour isn't light, so the filter shows its first light one.
    filter("Light");
    expect(await slide("ivory")).toHaveAccessibleName("ivory, 1 of 1");

    filter("On 2");
    expect(await slide("ivory")).toHaveAccessibleName("ivory, 2 of 2");
  });

  it("offers only All and On when the garment gives its colours no shade", async () => {
    renderPhone({}, [profile({}, { preview_template: "flat-lay-01" })]);
    await slide("black");
    expect(
      within(screen.getByRole("radiogroup", { name: "Show colours" }))
        .getAllByRole("radio")
        .map((option) => option.textContent),
    ).toEqual(["All 2", "On 2"]);
  });

  it("says so when a filter leaves no colour, and keeps the rest of the section", async () => {
    renderPhone({ colors: [] });
    await slide("black");
    filter("On 0");
    expect(await screen.findByText("No colours here.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /, \d+ of \d+$/ })).toBeNull();
    expect(screen.getByLabelText("Shirt")).toBeInTheDocument();
  });

  it("asks before a swatch's tap deletes an image with layers", async () => {
    const layered = {
      id: "flat-lay-01-black",
      template: "flat-lay-01",
      colour: "black",
      layers: "./layers/flat-lay-01-black.yaml",
    };
    const { onUpdate } = renderPhone({ media: [layered] });
    await slide("black");

    fireEvent.click(within(rail()).getByRole("button", { name: "black, on sale" }));
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Remove an image with layers?" })).getByRole(
        "button",
        { name: "Remove image" },
      ),
    );

    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ colors: ["ivory"], media: [] }),
    );
  });

  it("puts the slide first, then the rail, then the shirt, its sizes and the shade buttons", async () => {
    const { container } = renderPhone();
    const show = await slide("black");
    const shirt = screen.getByLabelText("Shirt");
    const order = [
      screen.getByRole("radiogroup", { name: "Show colours" }),
      show,
      rail(),
      shirt,
      screen.getByRole("group", { name: "Sizes" }),
      screen.getByRole("button", { name: "All dark" }),
    ];
    order.slice(1).forEach((after, i) => {
      const before = order[i] as HTMLElement;
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    // Phone rows, not the desktop's titled box.
    expect(container.querySelector("fieldset")).toBeNull();
    expect(shirt.tagName).toBe("SELECT");
  });

  it("sells one shade from its button, which the filter only shows", async () => {
    const { onUpdate } = renderPhone();
    await slide("black");
    filter("Light");
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "All dark" }));
    expect(onUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ colors: ["black", "navy"] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "All light" }));
    expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ colors: ["ivory"] }));
  });

  it("fetches only the neighbouring slides' pictures ahead, to spare mobile data", async () => {
    const server = globalThis.fetch;
    const preloaded: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input !== "string") return server(input, init);
      preloaded.push(input);
      return Promise.resolve(new Response("webp"));
    });
    const moss = profile(
      { black: "dark", ivory: "light", moss: "dark", navy: "dark" },
      { preview_template: "flat-lay-01" },
    );
    renderPhone({ colors: ["ivory"] }, [moss]);
    await slide("ivory");

    await waitFor(() => expect(preloaded).toHaveLength(2));
    expect(preloaded).toEqual([
      "/api/files/templates/flat-lay-01/black",
      "/api/files/templates/flat-lay-01/moss",
    ]);
  });
});
