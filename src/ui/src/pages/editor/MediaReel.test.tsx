import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { must } from "../../test/helpers";
import type { MediaFileSummary, MediaEntry } from "../../types";
import { MediaReel } from "./MediaReel";

/**
 * The reel, mounted on its own.
 *
 * The drag is the reason this is a module: the reel's order *is* the order Etsy
 * shows the images in, and the first tile is the shop thumbnail. Reaching these
 * handlers used to mean rendering the whole Listing Images tab with two mocked
 * endpoints behind it, so the drag was the part of the tab nothing exercised.
 */

const SIZING: MediaFileSummary = {
  name: "sizing.png",
  file: "common-media/sizing.png",
  ref: "common-media/sizing.png",
  kind: "image",
};

function reel(over: Partial<Parameters<typeof MediaReel>[0]> = {}) {
  const props = {
    media: [] as MediaEntry[],
    scene: null,
    swatchTemplate: null,
    selectedIndex: null,
    listing: "take-a-hike" as string | null,
    files: [SIZING],
    onRemove: vi.fn(),
    onReorder: vi.fn(),
    onFocus: vi.fn(),
    ...over,
  };
  render(<MediaReel {...props} />);
  return props;
}

function tiles(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".rtile"));
}

const tile = (index: number) => must(tiles()[index]);
const face = (index: number) => document.querySelectorAll(".rtile__face")[index] as HTMLElement;

/** Picks up tile `from` and holds it over tile `over`. */
function carry(from: number, over: number) {
  fireEvent.dragStart(tile(from));
  fireEvent.dragOver(tile(over));
}

const INTRO: MediaFileSummary = {
  name: "intro.mp4",
  file: "common-media/intro.mp4",
  ref: "common-media/intro.mp4",
  kind: "video",
};

const THREE: MediaEntry[] = [
  { template: "flat-lay-01", colour: "black" },
  { template: "flat-lay-01", colour: "ivory" },
  SIZING.ref,
];

describe("MediaReel", () => {
  it("says how full the listing is against Etsy's ceiling", () => {
    reel({ media: THREE });
    expect(screen.getByText("3 of 20 images")).toBeTruthy();
    expect(screen.getByText("0 of 2 videos")).toBeTruthy();
  });

  it("counts images and videos apart, as Etsy caps them", () => {
    reel({ media: [THREE[0] as MediaEntry, "common-media/intro.mp4", ...THREE.slice(1)] });
    expect(screen.getByText("3 of 20 images")).toBeTruthy();
    expect(screen.getByText("1 of 2 videos")).toBeTruthy();
  });

  it("draws one of the listing's own files from under that listing", () => {
    reel({ media: ["./shots/back.png"] });
    expect(screen.getByAltText("back")).toHaveAttribute(
      "src",
      "/api/files/listings/take-a-hike/shots%2Fback.png?thumbnail=1",
    );
  });

  it("marks the first tile as the Etsy thumbnail, and only the first", () => {
    reel({ media: THREE });
    expect(screen.getAllByText("Etsy thumbnail")).toHaveLength(1);
    expect(within(must(tiles()[0])).getByText("Etsy thumbnail")).toBeTruthy();
  });

  it("numbers every tile by the position Etsy will show it in", () => {
    reel({ media: THREE });
    expect(tiles().map((tile) => tile.querySelector(".rtile__pos")?.textContent)).toEqual([
      "1",
      "2",
      "3",
    ]);
  });

  it("invites a drag while there is room", () => {
    reel({ media: Array.from({ length: 19 }, (_, i) => `a-${i}.png`) });
    expect(screen.getByText("Drag a tile to change the order Etsy shows them in")).toBeTruthy();
    expect(screen.queryByText(/remove one before adding another/)).toBeNull();
  });

  it("says what to do at the ceiling instead of how to reorder", () => {
    reel({ media: Array.from({ length: 20 }, (_, i) => `a-${i}.png`) });
    expect(screen.getByText(/remove one before adding another/)).toBeTruthy();
    expect(screen.queryByText(/Drag a tile/)).toBeNull();
  });

  it("says nothing is there yet for an empty listing", () => {
    reel();
    expect(screen.getByText(/Nothing here yet/)).toBeTruthy();
  });
});

/** Videos sit inline in the one reel, because `media:` is the gallery
 * (ADR-0045): a muted clip showing its own frame, marked as a clip. */
describe("MediaReel's videos", () => {
  const GALLERY: MediaEntry[] = ["a.png", INTRO.ref, "b.png", "./close-up.mov"];

  function clip(index: number): HTMLVideoElement {
    const element = tiles()[index]?.querySelector("video");
    expect(element).toBeTruthy();
    return element as HTMLVideoElement;
  }

  it("draws a video as a muted, metadata-only clip resting on its poster frame", () => {
    reel({ media: GALLERY });
    const video = clip(1);
    expect(video).toHaveAttribute("src", "/api/files/common-media/shop/intro.mp4#t=0.5");
    expect(video).toHaveAttribute("preload", "metadata");
    expect(video.muted).toBe(true);
    expect(tiles()[1]?.querySelector("img")).toBeNull();
    expect(clip(3)).toHaveAttribute("src", "/api/files/listings/take-a-hike/close-up.mov#t=0.5");
  });

  it("marks a video tile with a play badge", () => {
    reel({ media: GALLERY });
    expect(tiles().map((t) => t.querySelector(".rtile__play") !== null)).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it("labels the featured slot, where Etsy pins the first video", () => {
    reel({ media: GALLERY });
    expect(screen.getAllByText("Featured · shown 2nd")).toHaveLength(1);
    expect(tiles()[1]).toHaveTextContent("Featured · shown 2nd");
  });

  it("has no featured slot without a video", () => {
    reel({ media: THREE });
    expect(screen.queryByText("Featured · shown 2nd")).toBeNull();
  });

  it("plays a clip on hover and puts it back on its poster frame after", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const props = reel({ media: GALLERY, files: [INTRO] });
    const clipFace = face(1);

    fireEvent.mouseEnter(clipFace);
    expect(play).toHaveBeenCalledTimes(1);
    expect(props.onFocus).not.toHaveBeenCalled();

    fireEvent.mouseLeave(clipFace);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(clip(1).currentTime).toBe(0.5);
  });
});

describe("MediaReel's drag", () => {
  it("shows a drop the gallery rules refuse as refused, not as a landing place", () => {
    reel({ media: ["a.png", INTRO.ref, "b.png"] });

    carry(2, 0);
    expect(tile(0).className).toContain("rtile--over");

    fireEvent.dragOver(tile(1));
    expect(tile(1).className).toContain("rtile--refused");
    expect(tile(1).className).not.toContain("rtile--over");
  });

  it("lets a video tile be carried", () => {
    const props = reel({ media: ["a.png", INTRO.ref, "b.png", "./close-up.mov"] });

    carry(3, 1);
    fireEvent.drop(tile(1));

    expect(props.onReorder).toHaveBeenCalledWith(3, 1);
  });

  it("reports the move once the tile is dropped", () => {
    const props = reel({ media: THREE });

    carry(0, 2);
    fireEvent.drop(tile(2));

    expect(props.onReorder).toHaveBeenCalledWith(0, 2);
  });

  it("keeps the drop from the browser, which would open the dropped picture", () => {
    const props = reel({ media: THREE });

    carry(0, 2);
    // fireEvent answers false when the handler cancelled the default.
    expect(fireEvent.drop(tile(2))).toBe(false);
    expect(props.onReorder).toHaveBeenCalledWith(0, 2);
  });

  it("gives a carried tile a plain-text payload and a move, which Firefox needs to start a drag", () => {
    reel({ media: THREE });
    const dataTransfer = { effectAllowed: "all", setData: vi.fn() };

    fireEvent.dragStart(tile(0), { dataTransfer });

    expect(dataTransfer.setData).toHaveBeenCalledWith("text/plain", expect.any(String));
    expect(dataTransfer.effectAllowed).toBe("move");
  });

  it("carries the tile rather than the picture inside it", () => {
    reel({ media: THREE });
    for (const picture of document.querySelectorAll(".rtile img")) {
      expect(picture).toHaveAttribute("draggable", "false");
    }
  });

  it("reports nothing for a drop with no drag behind it", () => {
    const props = reel({ media: THREE });
    fireEvent.drop(tile(1));
    expect(props.onReorder).not.toHaveBeenCalled();
  });

  it("clears the carried tile when the drag ends without a drop", () => {
    reel({ media: THREE });
    const first = tile(0);

    fireEvent.dragStart(first);
    expect(first.className).toContain("rtile--dragging");
    fireEvent.dragEnd(first);
    expect(first.className).not.toContain("rtile--dragging");
  });

  it("highlights the tile being dragged over, but never the carried one", () => {
    reel({ media: THREE });

    carry(0, 1);
    expect(tile(1).className).toContain("rtile--over");

    fireEvent.dragOver(tile(0));
    expect(tile(0).className).not.toContain("rtile--over");
  });
});

describe("MediaReel's other clicks", () => {
  it("leaves the preview alone when a tile is only hovered", () => {
    const props = reel({ media: THREE });
    fireEvent.mouseEnter(face(0));
    expect(props.onFocus).not.toHaveBeenCalled();
  });

  it("removes without also previewing the tile that slid into its place", () => {
    const props = reel({ media: THREE });
    fireEvent.click(screen.getByLabelText("Remove flat-lay-01 · ivory"));
    expect(props.onRemove).toHaveBeenCalledWith(1);
    expect(props.onFocus).not.toHaveBeenCalled();
  });

  it("previews a template tile on click", () => {
    const props = reel({ media: THREE });
    fireEvent.click(face(0));
    expect(props.onFocus).toHaveBeenCalledWith({
      kind: "template",
      template: "flat-lay-01",
      colour: "black",
    });
  });

  it("previews a shared tile on click", () => {
    const props = reel({ media: THREE });
    fireEvent.click(face(2));
    expect(props.onFocus).toHaveBeenCalledWith({ kind: "file", asset: SIZING });
  });

  it("stays silent for a ref whose file has gone from common-media/", () => {
    const props = reel({ media: ["common-media/deleted.png"], files: [SIZING] });
    fireEvent.click(face(0));
    expect(props.onFocus).not.toHaveBeenCalled();
    expect(screen.getByText("deleted")).toBeTruthy();
  });

  it("marks the tile that supplies a colour's Etsy swatch", () => {
    reel({ media: THREE, swatchTemplate: "flat-lay-01" });
    expect(document.querySelectorAll(".rtile__swatch")).toHaveLength(2);
  });
});

describe("a mockup tile's layers (interactions.md, Opening the editors)", () => {
  const mockup = (id: string): MediaEntry => ({ id, template: "flat-lay-01", colour: id });

  it("shows how many layers a mockup has, and amber when one of its images has problems", () => {
    reel({
      media: [mockup("black"), mockup("ivory"), "common-media/sizing.png"],
      layerCounts: { ivory: 3 },
      withIssues: new Set([1]),
    });

    expect(within(tile(1)).getByTitle("3 layers")).toHaveTextContent("3");
    expect(within(tile(0)).queryByTitle(/layers?$/)).toBeNull();
    expect(within(tile(0)).getByTitle("Has problems to fix")).toBeInTheDocument();
    expect(within(tile(1)).queryByTitle("Has problems to fix")).toBeNull();
  });

  it("opens a mockup in the image editor from its Edit, but not a plain file", () => {
    const onEdit = vi.fn();
    const { onFocus } = reel({ media: [mockup("ivory"), "common-media/sizing.png"], onEdit });

    fireEvent.click(screen.getByRole("button", { name: "Edit flat-lay-01 · ivory" }));

    expect(onEdit).toHaveBeenCalledWith("ivory");
    expect(onFocus).not.toHaveBeenCalled();
    expect(within(tile(1)).queryByRole("button", { name: /^Edit/ })).toBeNull();
  });
});
