import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListings, listingDetail } from "../../test/listings";
import type { ListingDetail } from "../../types";
import { ImagesTab } from "./ImagesTab";

/** Canvas images on the Images tab (layer editor spec, *Canvas images*): a blank square the
 * image editor draws on, added from the Add media panel and tied to no colour. */

const CANVAS = { id: "canvas", canvas: "square" as const, layers: "./layers/canvas.yaml" };

function renderTab(over: Partial<ListingDetail> = {}, onEdit?: (entry: string) => void) {
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  const onUpdate = vi.fn();
  const detail = listingDetail({
    design: {},
    design_content_hash: "d1",
    picture_versions: { canvas: { scene: "c1", layered: "l1" } },
    ...over,
  });
  render(<ImagesTab detail={detail} onUpdate={onUpdate} {...(onEdit ? { onEdit } : {})} />);
  return onUpdate;
}

beforeEach(() => {
  fakeListings().listCommonMedia.mockResolvedValue([]);
  fakeListings().listListingMediaFiles.mockResolvedValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("canvas images", () => {
  it("adds a blank square canvas to the end of the gallery, each with its own id", async () => {
    const onUpdate = renderTab({ media: ["./front.png", CANVAS] }, vi.fn());
    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Add canvas image" }));

    expect(onUpdate).toHaveBeenCalledWith({
      media: ["./front.png", CANVAS, { id: "canvas-2", canvas: "square" }],
    });
  });

  it("offers no canvas where the image editor can't open one", async () => {
    renderTab({ media: [] });
    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());

    expect(screen.queryByRole("button", { name: "Add canvas image" })).not.toBeInTheDocument();
  });

  it("shows a canvas drawn by its layers, opens it in the image editor and removes it", async () => {
    const onEdit = vi.fn();
    const onUpdate = renderTab({ media: ["./front.png", CANVAS] }, onEdit);
    await waitFor(() => expect(fakeCalibrator().listTemplates).toHaveBeenCalled());

    const tile = screen.getByRole("img", { name: "Canvas" });
    expect(tile).toHaveAttribute(
      "src",
      "/api/listings/take-a-hike/canvas-preview?entry=canvas&scale=tile&v=l1",
    );
    fireEvent.click(tile);
    fireEvent.click(await screen.findByRole("button", { name: "Edit image" }));
    expect(onEdit).toHaveBeenCalledWith("canvas");

    fireEvent.click(screen.getByRole("button", { name: "Remove from listing" }));
    expect(onUpdate).toHaveBeenCalledWith({ media: ["./front.png"] });
  });
});
