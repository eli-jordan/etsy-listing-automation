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
  it("asks for a layered picture only once the save it shows has landed", async () => {
    const entry = {
      id: "first",
      template: "flat-lay-01",
      colour: "black",
      layers: "./layers/first.yaml",
      sample: { id: "s1", proof: "v1" },
    };
    const first = custom({
      media: [entry],
      picture_versions: { first: { scene: "bare-1", layered: "drawn-1" } },
    });
    const tab = (detail: ListingDetail) => (
      <ImagesTab detail={detail} onUpdate={vi.fn()} samples={SAMPLES} />
    );
    const view = render(tab(first));
    const image = await screen.findByAltText("flat-lay-01 · black");
    expect(image.getAttribute("src")).toContain("v=drawn-1&entry=first&layers=1");
    const before = image.getAttribute("src");

    const unsaved = { ...first, media: [{ ...entry, sample: { id: "s2", proof: "v1" } }] };
    view.rerender(tab(unsaved));
    expect(image.getAttribute("src")).toBe(before);

    const picture_versions = { first: { scene: "bare-2", layered: "drawn-2" } };
    view.rerender(tab({ ...unsaved, modified_at: LATER, picture_versions }));
    expect(image.getAttribute("src")).toContain("v=drawn-2&entry=first&layers=1");
  });

  it("previews the selected entry when two mockups share a colour", async () => {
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
        detail={custom({
          media: [first, second],
          picture_versions: { first: { scene: "a" }, second: { scene: "b" } },
        })}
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

  it("previews each mockup at the version of its saved picture", async () => {
    const media = [
      { id: "black", template: "flat-lay-01", colour: "black", sample: { id: "s2", proof: "v1" } },
    ];
    const { container } = render(
      <ImagesTab
        detail={custom({ media, picture_versions: { black: { scene: "bare-1" } } })}
        onUpdate={vi.fn()}
        samples={SAMPLES}
      />,
    );

    const [tile] = await screen.findAllByAltText("flat-lay-01 · black");
    if (tile === undefined) throw new Error("no tile");
    fireEvent.click(tile);

    await waitFor(() =>
      expect(container.querySelector(".preview-stage__open img")).toHaveAttribute(
        "src",
        "/api/listings/pet-tee/scene-preview?template=flat-lay-01&colour=black" +
          "&v=bare-1&entry=black",
      ),
    );
  });
});
