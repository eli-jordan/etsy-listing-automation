import type { PhotoWarpTemplate } from "../types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { must } from "../test/helpers";
import type { MultipleTemplate } from "../types";
import { MultipleEditor } from "./MultipleEditor";
import { PHOTO_WARP } from "../test/marigold";
import { calibratorServer } from "../test/calibratorServer";

const SPACE: [number, number] = [400, 200];

const CONFIG: PhotoWarpTemplate<MultipleTemplate> = {
  kind: "multiple",
  labels: [],
  colour_coverage: "exact",
  placements: [
    {
      id: "fixture-placement-1",
      colour: "black",
      bounding_box: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
    },
  ],
  renderer: PHOTO_WARP,
};

afterEach(() => vi.restoreAllMocks());

let server: ReturnType<typeof calibratorServer>;

beforeEach(() => {
  // The editor fetches its previews, and the test-design picker the library.
  server = calibratorServer();
});

/** The canvas draws at the image's natural size, which jsdom never reports
 * for itself -- so a test that touches a box or its caption has to say what
 * the preview PNG was. */
function loadPreview(img: HTMLElement): void {
  Object.defineProperty(img, "naturalWidth", { value: 960, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: 576, configurable: true });
  fireEvent.load(img);
}

describe("MultipleEditor", () => {
  it("fetches a preview of the whole scene (all placements, no colour selector)", async () => {
    render(
      <MultipleEditor
        templateName="colour-chart-01"
        config={CONFIG}
        space={SPACE}
        onChange={vi.fn()}
        design="bundled-grid"
        onDesignChange={vi.fn()}
        knownColours={[]}
      />,
    );

    await waitFor(() =>
      expect(server.previews("editor")).toEqual([
        {
          placements: CONFIG.placements,
          renderer: CONFIG.renderer,
          design: "bundled-grid",
        },
      ]),
    );
  });

  it("adding a box from the canvas appends a placement", async () => {
    const onChange = vi.fn();
    render(
      <MultipleEditor
        templateName="colour-chart-01"
        config={CONFIG}
        space={SPACE}
        onChange={onChange}
        design="bundled-grid"
        onDesignChange={vi.fn()}
        knownColours={[]}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "+ Add box" }));
    expect(must(onChange.mock.calls[0])[0].placements).toHaveLength(2);
  });

  /** The colour is the one thing about a placement the photo cannot show, and
   * it is now a caption on the box rather than a field in a side panel. */
  it("editing a box's caption assigns that placement's colour", async () => {
    const onChange = vi.fn();
    render(
      <MultipleEditor
        templateName="colour-chart-01"
        config={CONFIG}
        space={SPACE}
        onChange={onChange}
        design="bundled-grid"
        onDesignChange={vi.fn()}
        knownColours={["ivory"]}
      />,
    );

    loadPreview(await screen.findByAltText("Rendered preview"));
    fireEvent.click(screen.getByRole("button", { name: "black" }));
    fireEvent.change(screen.getByLabelText("Colour for box 1"), { target: { value: "ivory" } });

    expect(must(onChange.mock.calls[0])[0].placements[0].colour).toBe("ivory");
  });

  it("says how many boxes still have no colour", async () => {
    const config: PhotoWarpTemplate<MultipleTemplate> = {
      ...CONFIG,
      placements: [
        ...CONFIG.placements,
        { ...must(CONFIG.placements[0]), id: "fixture-placement-2", colour: "" },
      ],
    };
    render(
      <MultipleEditor
        templateName="colour-chart-01"
        config={config}
        space={SPACE}
        onChange={vi.fn()}
        design="bundled-grid"
        onDesignChange={vi.fn()}
        knownColours={[]}
      />,
    );

    expect(
      await screen.findByText("1 box has no colour — can't mark calibrated yet"),
    ).toBeInTheDocument();
  });

  it("offers the empty state, not a canvas, when the photo has no boxes", async () => {
    render(
      <MultipleEditor
        templateName="colour-chart-01"
        config={{ ...CONFIG, placements: [] }}
        space={SPACE}
        onChange={vi.fn()}
        design="bundled-grid"
        onDesignChange={vi.fn()}
        knownColours={[]}
      />,
    );

    expect(await screen.findByText("No bounding boxes on this photo")).toBeInTheDocument();
  });
});
