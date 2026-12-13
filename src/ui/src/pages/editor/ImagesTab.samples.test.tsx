import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalibrator } from "../../test/calibrator";
import type { Sample } from "../../api/samples";
import { listingDetail, fakeListings } from "../../test/listings";
import type { ListingDetail, TemplateSummary } from "../../types";
import { ImagesTab } from "./ImagesTab";

/** A custom listing's Listing Images: each mockup prints one of its samples' proofs. */

const AT = "2026-12-01T10:00:00Z";
const LATER = "2026-12-02T09:00:00Z";

function sample(id: string, label: string, made: string[]): Sample {
  return {
    id,
    label,
    answers: {},
    proofs: made.map((madeAt, i) => ({ id: `v${i + 1}`, model: "gpt-image-2", made_at: madeAt })),
    saved_at: AT,
  } as Sample;
}

const SAMPLES = [sample("s1", "Frenchie", [AT, AT]), sample("s2", "Golden", [LATER])];

function custom(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({ name: "pet-tee", design: {}, kind: "custom", ...over });
}

const TEMPLATE: TemplateSummary = {
  name: "flat-lay-01",
  kind: "colour-matrix",
  colours: ["black", "white"],
  photos: [],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
  width: 480,
  height: 576,
};

beforeEach(() => {
  fakeListings().listCommonMedia.mockResolvedValue([]);
  fakeListings().listListingMediaFiles.mockResolvedValue([]);
  fakeCalibrator().listTemplates.mockResolvedValue([TEMPLATE]);
});

afterEach(() => vi.restoreAllMocks());

describe("ImagesTab on a custom listing", () => {
  it("previews and changes the selected entry when two mockups share a colour", async () => {
    const onUpdate = vi.fn();
    const first = {
      id: "first",
      template: "flat-lay-01",
      colour: "black",
      sample: { id: "s1", proof: "v1" },
    };
    const second = { ...first, id: "second", sample: { id: "s2", proof: "v1" } };
    const { container } = render(
      <ImagesTab
        detail={custom({ media: [first, second] })}
        onUpdate={onUpdate}
        samples={SAMPLES}
      />,
    );
    const tiles = await screen.findAllByAltText("flat-lay-01 · black");
    const secondTile = tiles.find((tile) => tile.getAttribute("src")?.includes("entry=second"));
    if (secondTile === undefined) throw new Error("second entry has no tile");
    fireEvent.click(secondTile);
    await waitFor(() =>
      expect(container.querySelector(".preview-stage__open img")?.getAttribute("src")).toContain(
        "entry=second",
      ),
    );
    const pickers = await screen.findAllByRole("combobox", {
      name: "Sample printed on flat-lay-01 · black",
    });
    const pane = pickers.at(-1);
    if (pane === undefined) throw new Error("no preview sample picker");
    fireEvent.change(pane, { target: { value: "s1/v2" } });
    expect(onUpdate).toHaveBeenCalledWith({
      media: [first, { ...second, sample: { id: "s1", proof: "v2" } }],
    });
  });
  it("adds a mockup printing the newest proof across the samples", async () => {
    const onUpdate = vi.fn();
    render(<ImagesTab detail={custom()} onUpdate={onUpdate} samples={SAMPLES} />);

    fireEvent.click(await screen.findByText("flat-lay-01"));
    fireEvent.click(screen.getByRole("button", { name: "black" }));

    expect(onUpdate).toHaveBeenCalledWith({
      media: [{ template: "flat-lay-01", colour: "black", sample: { id: "s2", proof: "v1" } }],
    });
  });

  it("adds a mockup with no sample before any proof is made", async () => {
    const onUpdate = vi.fn();
    render(<ImagesTab detail={custom()} onUpdate={onUpdate} samples={[]} />);

    fireEvent.click(await screen.findByText("flat-lay-01"));
    fireEvent.click(screen.getByRole("button", { name: "black" }));

    expect(onUpdate).toHaveBeenCalledWith({
      media: [{ template: "flat-lay-01", colour: "black" }],
    });
  });

  it("switches a tile to another sample's proof", async () => {
    const onUpdate = vi.fn();
    const media = [{ template: "flat-lay-01", colour: "black", sample: { id: "s2", proof: "v1" } }];
    render(<ImagesTab detail={custom({ media })} onUpdate={onUpdate} samples={SAMPLES} />);

    const [picker] = await screen.findAllByRole("combobox", {
      name: "Sample printed on flat-lay-01 · black",
    });
    if (picker === undefined) throw new Error("no picker on the tile");
    expect(picker).toHaveValue("s2/v1");
    fireEvent.change(picker, { target: { value: "s1/v2" } });

    expect(onUpdate).toHaveBeenCalledWith({
      media: [{ template: "flat-lay-01", colour: "black", sample: { id: "s1", proof: "v2" } }],
    });
  });

  it("says why a mockup prints nothing", async () => {
    const media = [
      { template: "flat-lay-01", colour: "black", sample: { id: "s9", proof: "v1" } },
      { template: "flat-lay-01", colour: "white" },
    ];
    render(<ImagesTab detail={custom({ media })} onUpdate={vi.fn()} samples={SAMPLES} />);

    expect(await screen.findByRole("option", { name: "s9 was removed" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "Choose a sample" })).toBeDisabled();
  });

  it("previews each mockup with a URL that changes with its sample", async () => {
    const media = [{ template: "flat-lay-01", colour: "black", sample: { id: "s2", proof: "v1" } }];
    const { container } = render(
      <ImagesTab detail={custom({ media })} onUpdate={vi.fn()} samples={SAMPLES} />,
    );

    const [tile] = await screen.findAllByAltText("flat-lay-01 · black");
    if (tile === undefined) throw new Error("no tile");
    fireEvent.click(tile);

    await waitFor(() =>
      expect(container.querySelector(".preview-stage__open img")).toHaveAttribute(
        "src",
        `/api/listings/pet-tee/scene-preview?template=flat-lay-01&colour=black&v=${encodeURIComponent(
          `per-order.s2/v1@${LATER}`,
        )}`,
      ),
    );
  });

  it("shows no picker on a stock listing", async () => {
    const media = [{ template: "flat-lay-01", colour: "black" }];
    render(<ImagesTab detail={listingDetail({ media })} onUpdate={vi.fn()} />);

    await screen.findAllByAltText("flat-lay-01 · black");
    expect(screen.queryByRole("combobox", { name: /Sample printed on/ })).toBeNull();
  });
});
