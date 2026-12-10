import type { PhotoWarpTemplate } from "../types";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SingleTemplate } from "../types";
import { SingleEditor } from "./SingleEditor";
import { PHOTO_WARP } from "../test/marigold";
import { calibratorServer } from "../test/calibratorServer";

const SPACE: [number, number] = [400, 200];

const CONFIG: PhotoWarpTemplate<SingleTemplate> = {
  kind: "single",
  labels: [],
  colour: null,
  bounding_box: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
  renderer: PHOTO_WARP,
};

afterEach(() => vi.restoreAllMocks());

let server: ReturnType<typeof calibratorServer>;

beforeEach(() => {
  // The editor fetches its previews, and the test-design picker the library.
  server = calibratorServer();
});

describe("SingleEditor", () => {
  it("fetches a preview with no colour selector and renders the box editor", async () => {
    render(
      <SingleEditor
        templateName="lifestyle-01"
        config={CONFIG}
        space={SPACE}
        onChange={vi.fn()}
        design="bundled-grid"
        onDesignChange={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(server.previews("editor")).toEqual([
        {
          bounding_box: CONFIG.bounding_box,
          renderer: CONFIG.renderer,
          design: "bundled-grid",
        },
      ]),
    );
    await screen.findByAltText("Rendered preview");
  });

  it("retains the saved colour without a garment colour field", async () => {
    const onChange = vi.fn();
    render(
      <SingleEditor
        templateName="lifestyle-01"
        config={{ ...CONFIG, colour: "black" }}
        space={SPACE}
        onChange={onChange}
        design="bundled-grid"
        onDesignChange={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText("Garment colour (optional)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Wrinkle strength"), { target: { value: "75" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ colour: "black" }));
  });

  /** One box, always selected: without this there was no way to get the
   * outline and its four handles off the artwork being judged. */
  it("hiding the placement outline leaves the render with no chrome", async () => {
    const { container } = render(
      <SingleEditor
        templateName="lifestyle-01"
        config={CONFIG}
        space={SPACE}
        onChange={vi.fn()}
        design="bundled-grid"
        onDesignChange={vi.fn()}
      />,
    );

    const img = await screen.findByAltText("Rendered preview");
    Object.defineProperty(img, "naturalWidth", { value: 480, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 576, configurable: true });
    fireEvent.load(img);
    expect(container.querySelectorAll(".quad-editor__box")).toHaveLength(1);

    fireEvent.click(screen.getByRole("switch", { name: "Show design box" }));
    expect(container.querySelectorAll(".quad-editor__box")).toHaveLength(0);
    expect(container.querySelectorAll(".quad-editor__handle")).toHaveLength(0);
  });
});
