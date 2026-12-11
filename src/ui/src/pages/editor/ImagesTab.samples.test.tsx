import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

  it("previews each mockup with its own sample, fetched again when proofs are remade", async () => {
    const media = [{ template: "flat-lay-01", colour: "black", sample: { id: "s2", proof: "v1" } }];
    const { container } = render(
      <ImagesTab detail={custom({ media })} onUpdate={vi.fn()} samples={SAMPLES} />,
    );

    const [tile] = await screen.findAllByAltText("flat-lay-01 · black");
    if (tile === undefined) throw new Error("no tile");
    fireEvent.click(tile);

    await waitFor(() =>
      expect(container.querySelector(".preview-stage__open img")).toHaveAttribute("src"),
    );
    const src = container.querySelector(".preview-stage__open img")?.getAttribute("src") ?? "";
    const query = new URL(src, "https://app").searchParams;
    expect(query.get("entry")).toBe('{"sample":{"id":"s2","proof":"v1"}}');
    expect(query.get("v")).toBe(`per-order.s1@${AT}+${AT},s2@${LATER}`);
  });
});

/** The edit dialog's Mockup layer (interactions, *The edit dialog*). */
describe("ImagesTab's edit dialog", () => {
  const WHITE = {
    id: "w",
    template: "flat-lay-01",
    colour: "white",
    sample: { id: "s1", proof: "v1" },
  };
  const BLACK = {
    id: "b",
    template: "flat-lay-01",
    colour: "black",
    sample: { id: "s2", proof: "v1" },
  };
  const TANK = sample("s3", "Tank", []);

  async function edit(
    index: number,
    detail = custom({ media: [WHITE, BLACK] }),
    samples = SAMPLES,
  ) {
    const onUpdate = vi.fn();
    render(<ImagesTab detail={detail} onUpdate={onUpdate} samples={samples} />);
    fireEvent.click(await screen.findByRole("button", { name: `Edit image ${index}` }));
    return { onUpdate, dialog: screen.getByRole("dialog", { name: "Edit image" }) };
  }

  it("opens on that image, its sample's proof chosen", async () => {
    const { dialog } = await edit(2);

    expect(within(dialog).getByText("Image 2 · flat-lay-01 · black")).toBeInTheDocument();
    expect(within(dialog).getByText("prints s2 · proof v1")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "Golden · Proof 1" })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "Frenchie · Proof 2" })).not.toBeChecked();
  });

  it("saves only once something changed, writing the entry in place with its id", async () => {
    const { onUpdate, dialog } = await edit(2);
    const save = within(dialog).getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    fireEvent.click(within(dialog).getByRole("radio", { name: "Frenchie · Proof 2" }));
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(save);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [WHITE, { ...BLACK, sample: { id: "s1", proof: "v2" } }],
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("previews the draft, not the saved image", async () => {
    const { dialog } = await edit(2);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Frenchie · Proof 2" }));

    const src = within(dialog).getByAltText("Preview of image 2").getAttribute("src") ?? "";
    expect(new URL(src, "https://app").searchParams.get("entry")).toBe(
      '{"sample":{"id":"s1","proof":"v2"}}',
    );
  });

  it.each([
    [
      "Cancel",
      (dialog: HTMLElement) =>
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" })),
    ],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("discards the draft on %s", async (_, close) => {
    const { onUpdate, dialog } = await edit(2);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Frenchie · Proof 2" }));
    close(dialog);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("names the samples with no proofs yet", async () => {
    const { dialog } = await edit(1, custom({ media: [WHITE] }), [...SAMPLES, TANK]);

    expect(within(dialog).getByText("Tank has no proofs yet.")).toBeInTheDocument();
  });

  it("offers a Polaroid under + Add, not usable yet", async () => {
    const { dialog } = await edit(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(within(dialog).getByRole("menuitem", { name: /Polaroid/ })).toBeDisabled();
  });

  it("closes only the + Add menu on Escape, keeping the dialog", async () => {
    const { dialog } = await edit(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(within(dialog).queryByRole("menuitem", { name: /Polaroid/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Edit image" })).toBeInTheDocument();
  });

  it("shows a stock listing's template and colour, and no samples", async () => {
    const media = [{ id: "b", template: "flat-lay-01", colour: "black" }];
    const onUpdate = vi.fn();
    render(<ImagesTab detail={listingDetail({ media })} onUpdate={onUpdate} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit image 1" }));
    const dialog = screen.getByRole("dialog", { name: "Edit image" });

    expect(
      within(dialog).getByText("flat-lay-01 · black", { selector: "span" }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("radiogroup", { name: "Sample" })).toBeNull();
  });
});
