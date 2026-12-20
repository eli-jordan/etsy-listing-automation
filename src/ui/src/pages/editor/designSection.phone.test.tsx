import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeApi } from "../../test/api";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListings } from "../../test/listings";
import { onPhone } from "../../test/touch";
import type { DesignMap, TemplateSummary } from "../../types";
import { ArtworkStrip } from "./ArtworkStrip";
import type { SlotTarget } from "./artwork";
import { DesignSelect } from "./DesignSelect";
import { CustomSummary, DesignSource } from "./DesignSource";
import { shirtFor } from "./shirtColours";

/**
 * The Design section on a phone (plan PR 6; spec R6, R10; interactions *Design*): the same
 * components the desktop strip mounts, laid out by their phone branches.
 */

const HIKE = "designs/take-a-hike.png";
const DARK_INK = "designs/take-a-hike-dark-ink.png";
const LIGHT_INK = "designs/take-a-hike-light-ink.png";
const PAIR: DesignMap = { "on-light": DARK_INK, "on-dark": LIGHT_INK };
const NO_LIGHT: DesignMap = { "on-light": null, "on-dark": LIGHT_INK };

const DESIGNS = [
  { name: "take-a-hike", file: HIKE },
  { name: "take-a-hike-dark-ink", file: DARK_INK },
  { name: "take-a-hike-light-ink", file: LIGHT_INK },
  { name: "camp-coffee", file: "designs/camp-coffee.png" },
];

const SWATCHES: Record<string, string> = {
  black: "#1a1a1a",
  navy: "#1f2a44",
  moss: "#4a5a3a",
  ivory: "#f4efe2",
  natural: "#d9ccb0",
};

const FLAT_LAY: TemplateSummary = {
  name: "flat-lay-01",
  kind: "colour-matrix",
  colours: Object.keys(SWATCHES),
  photos: [],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
  width: 480,
  height: 576,
};

const ALL = ["black", "ivory", "moss", "natural", "navy"];
const SPLIT = "Different designs on light & dark shirts";

beforeEach(() => {
  onPhone();
  fakeListings().listListingDesigns.mockResolvedValue(DESIGNS);
  fakeListings().listGarmentProfiles.mockResolvedValue([
    {
      name: "bella-canvas-3001",
      sizes: ["S"],
      color_hex: {},
      preview_template: "flat-lay-01",
      colors: { black: "dark", ivory: "light", moss: "dark", natural: "light", navy: "dark" },
    },
  ]);
  fakeCalibrator().listTemplates.mockResolvedValue([FLAT_LAY]);
  fakeCalibrator().getTemplateSwatch.mockImplementation(async (_name, colour) => {
    return SWATCHES[colour] ?? new Response(null, { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Harness({
  design,
  colours,
  onChange,
}: {
  design: DesignMap;
  colours: string[];
  onChange: (next: DesignMap) => void;
}) {
  const [open, setOpen] = useState<SlotTarget | null>(null);
  return (
    <ArtworkStrip
      design={design}
      colours={colours}
      garmentProfile="bella-canvas-3001"
      open={open}
      onOpen={setOpen}
      onChange={onChange}
      onPreview={() => undefined}
    />
  );
}

function renderStrip(design: DesignMap, colours = ALL) {
  const onChange = vi.fn();
  const view = render(<Harness design={design} colours={colours} onChange={onChange} />);
  return { ...view, onChange };
}

const slot = (title: string) => screen.getByRole("region", { name: title });
const tile = (region: HTMLElement) => region.querySelector(".design-tile");

describe("one design on a phone", () => {
  it("shows the file on the colour whose chip is tapped", async () => {
    renderStrip({ default: HIKE });
    const one = await screen.findByRole("region", { name: "For all shirts" });
    expect(one).toHaveTextContent("One design · every shirt");
    expect(one).toHaveTextContent("take-a-hike");

    const ivory = await screen.findByRole("button", { name: "See it on Ivory" });
    fireEvent.click(ivory);
    expect(ivory).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("See it on Ivory", { selector: "p" })).toBeInTheDocument();
    await waitFor(() => expect(tile(one)).toHaveStyle({ background: SWATCHES.ivory }));
  });

  it("draws the design from its preview, not the small thumbnail, so it is sharp at full width", async () => {
    renderStrip({ default: HIKE });
    const one = await screen.findByRole("region", { name: "For all shirts" });
    const picture = one.querySelector(".design-tile img");
    expect(picture?.getAttribute("src")).toContain("preview=1");
    expect(picture?.getAttribute("src")).not.toContain("thumbnail");
  });

  it("suggests a design per shade when sold on light and dark shirts", async () => {
    renderStrip({ default: HIKE });
    expect(await screen.findByText(/Sold on light and dark shirts/)).toBeInTheDocument();
  });
});

describe("the light and dark split on a phone", () => {
  it("turns on, putting the file in both slots", async () => {
    const { onChange } = renderStrip({ default: HIKE });
    const toggle = await screen.findByRole("switch", { name: SPLIT });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith({ "on-light": HIKE, "on-dark": HIKE });
  });

  it("turns off, asking which of two files to keep", async () => {
    const { onChange } = renderStrip(PAIR);
    const toggle = await screen.findByRole("switch", { name: SPLIT });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(
      screen.getByRole("dialog", { name: "Which design should every shirt print?" }),
    ).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("turns off without asking when both slots hold one file", async () => {
    const { onChange } = renderStrip({ "on-light": HIKE, "on-dark": HIKE });
    fireEvent.click(await screen.findByRole("switch", { name: SPLIT }));
    expect(onChange).toHaveBeenCalledWith({ default: HIKE });
  });

  it("lists the colours each slot prints on, and shows it on its lightest or darkest", async () => {
    renderStrip(PAIR);
    const light = slot("For light shirts");
    const dark = slot("For dark shirts");
    await within(dark).findByRole("list", { name: "Prints on" });
    const printsOn = (region: HTMLElement) =>
      within(within(region).getByRole("list", { name: "Prints on" }))
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("aria-label"));

    expect(printsOn(light)).toEqual(["Ivory", "Natural"]);
    expect(printsOn(dark)).toEqual(["Black", "Moss", "Navy"]);
    expect(light).toHaveTextContent("take-a-hike-dark-ink");
    expect(dark).toHaveTextContent("take-a-hike-light-ink");
    await waitFor(() => expect(tile(light)).toHaveStyle({ background: SWATCHES.ivory }));
    expect(tile(dark)).toHaveStyle({ background: SWATCHES.black });
  });

  it("flags an empty slot that colours need, naming them", async () => {
    renderStrip(NO_LIGHT);
    const light = slot("For light shirts");
    await waitFor(() => expect(light).toHaveClass("design-row--missing"));
    expect(light).toHaveTextContent("Ivory and Natural need it");
    expect(slot("For dark shirts")).not.toHaveClass("design-row--missing");
  });

  it("doesn't flag an empty slot no colour needs", async () => {
    renderStrip(NO_LIGHT, ["black", "navy"]);
    const light = slot("For light shirts");
    expect(light).not.toHaveClass("design-row--missing");
    expect(light).toHaveTextContent("Not used — no colour you sell needs it");
  });
});

describe("the design picker on a phone", () => {
  it("opens as a sheet for the slot, on its shirt colour, and picks a design", async () => {
    const { onChange } = renderStrip(PAIR);
    fireEvent.click(
      within(slot("For dark shirts")).getByRole("button", {
        name: "Change design for dark shirts",
      }),
    );
    const sheet = await screen.findByRole("dialog", { name: "Design for dark shirts" });
    expect(sheet).toHaveTextContent("Recent designs shown on Black");
    expect(within(sheet).getByPlaceholderText("Search your designs…")).toBeInTheDocument();
    expect(within(sheet).getByText("Upload a PNG")).toBeInTheDocument();

    fireEvent.click(await within(sheet).findByRole("button", { name: /camp-coffee/ }));
    expect(onChange).toHaveBeenCalledWith({
      "on-light": DARK_INK,
      "on-dark": "designs/camp-coffee.png",
    });
    expect(screen.queryByRole("dialog", { name: "Design for dark shirts" })).toBeNull();
  });

  it("searches the designs", async () => {
    renderStrip({ default: HIKE });
    fireEvent.click(await screen.findByRole("button", { name: "Change design for all shirts" }));
    const sheet = screen.getByRole("dialog", { name: "Design for all shirts" });
    await within(sheet).findByRole("button", { name: /camp-coffee/ });
    fireEvent.change(within(sheet).getByPlaceholderText("Search your designs…"), {
      target: { value: "coffee" },
    });
    expect(within(sheet).queryByRole("button", { name: /take-a-hike/ })).toBeNull();
    expect(within(sheet).getByRole("button", { name: /camp-coffee/ })).toBeInTheDocument();
  });
});

describe("shirtFor", () => {
  it("is the lightest light colour, or the darkest dark one", () => {
    expect(shirtFor("light", ["natural", "ivory"], SWATCHES)).toBe("ivory");
    expect(shirtFor("dark", ["navy", "moss", "black"], SWATCHES)).toBe("black");
  });

  it("is null when the shade has no colour", () => {
    expect(shirtFor("light", [], SWATCHES)).toBeNull();
  });
});

describe("the design source on a phone", () => {
  function renderSource(kind: "stock" | "custom", lockReason: string | null = null) {
    const onPick = vi.fn();
    render(
      <DesignSource kind={kind} lockReason={lockReason} onPick={onPick}>
        <p>picker</p>
      </DesignSource>,
    );
    return onPick;
  }

  it("offers the two sources as quiet tabs, named as the prototype names them", () => {
    renderSource("stock");
    const group = screen.getByRole("radiogroup", { name: "Where the design comes from" });
    expect(group).toHaveClass("seg--soft");
    const options = within(group).getAllByRole("radio");
    expect(options.map((option) => option.textContent)).toEqual([
      "Design file",
      "Designed per order",
    ]);
    expect(options[0]).toHaveAttribute("aria-checked", "true");
  });

  it("asks before a listing designs per order", () => {
    const onPick = renderSource("stock");
    fireEvent.click(screen.getByRole("radio", { name: "Designed per order" }));
    const ask = screen.getByRole("dialog", { name: "Design each order?" });
    expect(ask).toHaveTextContent("The current design becomes the style reference.");
    expect(onPick).not.toHaveBeenCalled();

    fireEvent.click(within(ask).getByRole("button", { name: "Design each order" }));
    expect(onPick).toHaveBeenCalledWith("custom");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("changes nothing when the seller cancels", () => {
    const onPick = renderSource("stock");
    fireEvent.click(screen.getByRole("radio", { name: "Designed per order" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("goes back to one design file without asking here", () => {
    const onPick = renderSource("custom");
    fireEvent.click(screen.getByRole("radio", { name: "Design file" }));
    expect(onPick).toHaveBeenCalledWith("stock");
  });

  it("keeps a live custom listing from switching back, with no note of why", () => {
    const reason = "Deployed as a custom listing, so it stays one.";
    renderSource("custom", reason);
    expect(screen.getByRole("radio", { name: "Design file" })).toBeDisabled();
    expect(screen.queryByText(reason)).toBeNull();
  });
});

describe("the per-order summary on a phone", () => {
  it("has one way to Customisation, not a link per step", () => {
    const onOpen = vi.fn();
    render(
      <CustomSummary
        styleReference="style/jasper.png"
        styleUrl="/style.png"
        counts={{ questions: 2, samples: 3 }}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByText("A design made from the buyer’s photo")).toBeVisible();
    expect(screen.queryByRole("list", { name: "Set up" })).toBeNull();
    expect(screen.queryByText("2 buyer questions")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Edit in Customisation/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("asks a fresh setup to start in Customisation", () => {
    render(
      <CustomSummary
        styleReference={null}
        styleUrl={null}
        counts={{ questions: 0, samples: 0 }}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Set up in Customisation/ })).toBeInTheDocument();
  });
});

describe("a listing template's design on a phone", () => {
  it("says each PNG brings its own design, at least the template's minimum", async () => {
    fakeCalibrator().listDesigns.mockResolvedValue([]);
    fakeApi().on("GET", "/api/listing-templates", () => [
      { name: "cc1717", design_minimum: { width: 3780, height: 4440 } },
    ]);
    render(
      <DesignSelect
        preview={{ kind: "test", id: "bundled-grid" }}
        onPreview={vi.fn()}
        template="cc1717"
      />,
    );
    expect(screen.getByText("One PNG per listing")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Start a batch with PNGs and every PNG becomes one draft listing from this template. They need to be at least 3780 × 4440 px.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change preview design" })).toBeInTheDocument();
  });
});
