import { describe, expect, it } from "vitest";
import type { MediaFileSummary, ListingDetail, MediaEntry, TemplateSummary } from "../../types";
import {
  type Focus,
  entryFocus,
  firstFocus,
  focusRef,
  isFocusRef,
  restoreFocus,
  stillThere,
  viewFocus,
} from "./focus";

/** The locator can point the preview at something the listing has *not*
 * taken: its `reelIndex` is null, and the Add/Remove button, the lightbox and
 * the pane's title all turn on that. */

const FLAT_LAY: TemplateSummary = {
  name: "flat-lay-01",
  kind: "colour-matrix",
  colours: ["black"],
  photos: [{ colour: "black", file: "mockup-templates/flat-lay-01/black.png" }],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
};

const SIZING: MediaFileSummary = {
  name: "sizing.png",
  file: "common-media/sizing.png",
  ref: "common-media/sizing.png",
  kind: "image",
};

function listing(media: MediaEntry[]): ListingDetail {
  return { media, issues: [] } as unknown as ListingDetail;
}

const ON_TEMPLATE: Focus = { kind: "template", template: "flat-lay-01", colour: "black" };
const ON_SHARED: Focus = { kind: "file", asset: SIZING };

describe("viewFocus, for a template", () => {
  it("reports it as in the listing when media carries it", () => {
    const view = viewFocus(
      ON_TEMPLATE,
      listing([{ template: "flat-lay-01", colour: "black" }]),
      [FLAT_LAY],
      null,
    );
    expect(view.reelIndex).toBe(0);
  });

  it("reports -1 for something the locator is only offering", () => {
    const view = viewFocus(ON_TEMPLATE, listing([]), [FLAT_LAY], null);
    expect(view.reelIndex).toBeNull();
  });

  it("captions it with the file the server resolved", () => {
    const view = viewFocus(ON_TEMPLATE, listing([]), [FLAT_LAY], null);
    expect(view.path).toBe("mockup-templates/flat-lay-01/black.png");
  });

  it("falls back to the convention for a template not in the loaded list", () => {
    const view = viewFocus(ON_TEMPLATE, listing([]), [], null);
    expect(view.path).toBe("mockup-templates/flat-lay-01/black.png");
  });

  it("titles it with the template and colour", () => {
    expect(viewFocus(ON_TEMPLATE, listing([]), [FLAT_LAY], null).title).toBe("flat-lay-01 · black");
  });

  it("renders the saved listing's scene when there is one to resolve from", () => {
    const view = viewFocus(ON_TEMPLATE, listing([]), [FLAT_LAY], {
      listing: "take-a-hike",
      version: "abc123",
    });
    expect(view.picture).toBe(
      "/api/listings/take-a-hike/scene-preview?template=flat-lay-01&colour=black&v=abc123",
    );
  });
});

describe("viewFocus, for a shared asset", () => {
  it("finds its position in the reel", () => {
    const view = viewFocus(ON_SHARED, listing(["a.png", SIZING.ref]), [], null);
    expect(view.reelIndex).toBe(1);
  });

  it("reports -1 when the listing has not taken it", () => {
    const view = viewFocus(ON_SHARED, listing([]), [], null);
    expect(view.reelIndex).toBeNull();
  });

  it("captions it with the workspace path the server already gave", () => {
    expect(viewFocus(ON_SHARED, listing([]), [], null).path).toBe("common-media/sizing.png");
  });

  it("shows the file itself, never a render -- it is already what Etsy gets", () => {
    const view = viewFocus(ON_SHARED, listing([]), [], {
      listing: "take-a-hike",
      version: "abc123",
    });
    expect(view.picture).toBe("/api/files/common-media/shop/sizing.png");
  });
});

describe("viewFocus, for what kind of thing it is", () => {
  it("says a template is an image", () => {
    expect(viewFocus(ON_TEMPLATE, listing([]), [FLAT_LAY], null).kind).toBe("image");
  });

  it("says a clip is a video, and points at its file rather than a thumbnail", () => {
    const clip: MediaFileSummary = {
      name: "intro.mp4",
      file: "common-media/intro.mp4",
      ref: "common-media/intro.mp4",
      kind: "video",
    };
    const view = viewFocus({ kind: "file", asset: clip }, listing([]), [], null);
    expect(view.kind).toBe("video");
    expect(view.picture).toBe("/api/files/common-media/shop/intro.mp4");
  });
});

describe("a focus remembered across a refresh", () => {
  it("keeps a file's ref and finds its summary again", () => {
    const ref = focusRef({ kind: "file", asset: SIZING });
    expect(ref).toEqual({ kind: "file", ref: SIZING.ref });
    expect(restoreFocus(ref, [], [SIZING])).toEqual({ kind: "file", asset: SIZING });
  });

  it("finds a template and colour the lists still have", () => {
    const ref = { kind: "template", template: "flat-lay-01", colour: "black" } as const;
    expect(restoreFocus(ref, [FLAT_LAY], [])).toEqual(ref);
  });

  it("finds a template's fixed scene, which has no colour", () => {
    const ref = { kind: "template", template: "flat-lay-01", colour: null } as const;
    expect(restoreFocus(ref, [FLAT_LAY], [])).toEqual(ref);
  });

  it("restores nothing for what is not listed", () => {
    const file = { kind: "file", ref: "common-media/gone.png" } as const;
    const template = { kind: "template", template: "gone", colour: null } as const;
    const colour = { kind: "template", template: "flat-lay-01", colour: "teal" } as const;
    expect(restoreFocus(file, [FLAT_LAY], [SIZING])).toBeNull();
    expect(restoreFocus(template, [FLAT_LAY], [SIZING])).toBeNull();
    expect(restoreFocus(colour, [FLAT_LAY], [SIZING])).toBeNull();
    expect(restoreFocus(null, [FLAT_LAY], [SIZING])).toBeNull();
  });

  it("accepts only the shapes it wrote", () => {
    expect(isFocusRef({ kind: "file", ref: "a.png" })).toBe(true);
    expect(isFocusRef({ kind: "template", template: "t", colour: null })).toBe(true);
    expect(isFocusRef({ kind: "template", template: "t" })).toBe(false);
    expect(isFocusRef({ kind: "file" })).toBe(false);
    expect(isFocusRef("a.png")).toBe(false);
    expect(isFocusRef(null)).toBe(false);
  });
});

describe("the focus the stage opens on", () => {
  it("is the reel's first template entry", () => {
    const media: MediaEntry[] = [{ template: "flat-lay-01", colour: "black" }, SIZING.ref];
    expect(firstFocus(media, [FLAT_LAY], [SIZING])).toEqual(ON_TEMPLATE);
  });

  it("is the reel's first file, with its summary", () => {
    expect(firstFocus([SIZING.ref], [FLAT_LAY], [SIZING])).toEqual(ON_SHARED);
  });

  it("is nothing for an empty reel, or a first entry not listed yet", () => {
    expect(firstFocus([], [FLAT_LAY], [SIZING])).toBeNull();
    expect(firstFocus([{ template: "flat-lay-01", colour: "black" }], [], [])).toBeNull();
  });
});

describe("a template whose photos share a filename prefix", () => {
  // It lists each photo's whole stem as its colour; media stores the slug.
  const PREFIXED: TemplateSummary = {
    ...FLAT_LAY,
    name: "hanging",
    colours: ["hanging-white", "hanging-black"],
  };

  it("still opens the stage on the reel's first entry", () => {
    expect(firstFocus([{ template: "hanging", colour: "white" }], [PREFIXED], [])).toEqual({
      kind: "template",
      template: "hanging",
      colour: "white",
    });
  });

  it("restores a remembered colour, and still nothing for one it lacks", () => {
    const white = { kind: "template", template: "hanging", colour: "white" } as const;
    const teal = { kind: "template", template: "hanging", colour: "teal" } as const;
    expect(restoreFocus(white, [PREFIXED], [])).toEqual(white);
    expect(restoreFocus(teal, [PREFIXED], [])).toBeNull();
  });

  // A template renamed after its photos (cc1717-folded-with-hat-and-leaf's files are still
  // cc1717-folded-hat-and-leaf-<colour>.png): the server finds a photo by its colour's
  // trailing segments, so the editor must too, or its Design position goes missing.
  it("restores a colour whose photos carry another prefix than the template's name", () => {
    const renamed = { ...PREFIXED, name: "folded-with-hat", colours: ["folded-hat-blue-jean"] };
    const jean = { kind: "template", template: "folded-with-hat", colour: "blue-jean" } as const;
    expect(restoreFocus(jean, [renamed], [])).toEqual(jean);
    expect(restoreFocus({ ...jean, colour: "teal" }, [renamed], [])).toBeNull();
  });
});

describe("a canvas focus", () => {
  const CANVAS = { id: "canvas", canvas: "square" as const };

  it("points at the canvas, and lets go once the gallery has lost it", () => {
    const focus = entryFocus(CANVAS);
    expect(focus).toEqual({ kind: "canvas", entry: "canvas" });
    expect(stillThere(focus, [CANVAS])).toEqual(focus);
    expect(stillThere(focus, [])).toBeNull();
  });
});
