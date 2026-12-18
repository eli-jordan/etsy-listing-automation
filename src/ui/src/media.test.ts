import { describe, expect, it } from "vitest";
import {
  galleryPicture,
  isInMedia,
  mediaKind,
  mediaLabel,
  missingColours,
  ownedTile,
  pictureFor,
  refName,
  scenePath,
  sceneSource,
  templatePicture,
} from "./media";
import { listingDetail } from "./test/listings";
import type { MediaEntry, TemplateSummary } from "./types";

/**
 * What `media:` holds, and what it looks like.
 *
 * These answers used to be spread across whichever tab first needed them --
 * three regexes for "strip the directory and the extension", and two
 * `design ? preview: photo` branches with different fallback orders. The
 * `pictureFor` cases below are what a single owner buys: one place to state
 * which endpoint answers which question.
 */

const FLAT_LAY: TemplateSummary = {
  name: "flat-lay-01",
  kind: "colour-matrix",
  colours: ["black", "ivory"],
  photos: [
    { colour: "black", file: "mockup-templates/flat-lay-01/black.png" },
    { colour: "ivory", file: "mockup-templates/flat-lay-01/ivory.png" },
  ],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
};

const SAVED = { listing: "take-a-hike", version: "abc123" };

describe("refName", () => {
  it("takes the stem of a ref", () => {
    expect(refName("common-media/sizing-chart.png")).toBe("sizing-chart");
  });

  it("takes the stem of a bare filename", () => {
    expect(refName("sizing-chart.png")).toBe("sizing-chart");
  });

  it("keeps a name with no extension", () => {
    expect(refName("common-media/README")).toBe("README");
  });

  it("strips only the last extension, so a dotted name survives", () => {
    expect(refName("designs/take-a-hike.v2.png")).toBe("take-a-hike.v2");
  });
});

describe("sceneSource", () => {
  it("renders a saved listing's scenes, keyed by its saved design", () => {
    expect(sceneSource("take-a-hike", "abc123")).toEqual({
      listing: "take-a-hike",
      version: "abc123",
    });
  });

  it("has nothing to resolve for an unnamed draft or a listing with no design", () => {
    expect(sceneSource("", "abc123")).toBeNull();
    expect(sceneSource("take-a-hike", null)).toBeNull();
    expect(sceneSource("take-a-hike", undefined)).toBeNull();
  });
});

describe("mediaLabel", () => {
  it("labels a colour-matrix entry with its template and colour", () => {
    expect(mediaLabel({ template: "flat-lay-01", colour: "black" })).toBe("flat-lay-01 · black");
  });

  it("labels a fixed-scene entry with the template alone", () => {
    expect(mediaLabel({ template: "rack-shot", colour: null })).toBe("rack-shot");
  });

  it("labels a shared asset by its filename", () => {
    expect(mediaLabel("common-media/sizing.png")).toBe("sizing");
  });
});

describe("isInMedia", () => {
  const media: MediaEntry[] = [
    "common-media/sizing.png",
    { template: "flat-lay-01", colour: "black" },
    { template: "rack-shot", colour: null },
  ];

  it("finds a template/colour pair", () => {
    expect(isInMedia(media, "flat-lay-01", "black")).toBe(true);
  });

  it("does not match a different colour of the same template", () => {
    expect(isInMedia(media, "flat-lay-01", "ivory")).toBe(false);
  });

  it("matches a fixed scene by a null colour", () => {
    expect(isInMedia(media, "rack-shot", null)).toBe(true);
  });

  it("matches a fixed scene whose entry leaves the colour out", () => {
    expect(isInMedia([{ template: "rack-shot" }], "rack-shot", null)).toBe(true);
  });

  it("never matches a shared asset", () => {
    expect(isInMedia(media, "common-media/sizing.png", null)).toBe(false);
  });
});

describe("missingColours", () => {
  it("is driven by what the listing sells, not by the template's photos", () => {
    const media = [{ template: "flat-lay-01", colour: "black" }];
    expect(missingColours(media, ["black", "ivory", "moss"], "flat-lay-01")).toEqual([
      "ivory",
      "moss",
    ]);
  });
});

describe("pictureFor", () => {
  it("renders a template with the saved listing's resolved artwork at full size", () => {
    const url = pictureFor({ template: "flat-lay-01", colour: "black" }, SAVED);
    expect(url).toBe(
      "/api/listings/take-a-hike/scene-preview?template=flat-lay-01&colour=black&v=abc123",
    );
  });

  it("gives a template a new URL once a position save for it lands, and no other", () => {
    const entry = { template: "flat-lay-01", colour: "black" };
    const before = pictureFor(entry, sceneSource("take-a-hike", "abc123", { "flat-lay-01": "p1" }));
    const after = pictureFor(entry, sceneSource("take-a-hike", "abc123", { "flat-lay-01": "p2" }));
    expect(after).not.toBe(before);
    const other = { template: "lifestyle-01", colour: null };
    expect(pictureFor(other, sceneSource("take-a-hike", "abc123", { "flat-lay-01": "p2" }))).toBe(
      pictureFor(other, SAVED),
    );
  });

  it("renders a multi-colour scene the same way, with no colour of its own", () => {
    expect(pictureFor({ template: "colour-chart-01", colour: null }, SAVED)).toBe(
      "/api/listings/take-a-hike/scene-preview?template=colour-chart-01&v=abc123",
    );
  });

  it("falls back to the bare photo when there is no saved listing to resolve from", () => {
    const url = pictureFor({ template: "flat-lay-01", colour: "black" }, null);
    expect(url).toBe("/api/files/templates/flat-lay-01/black");
  });

  it("uses the thumbnail for a tile, never a render", () => {
    const url = pictureFor({ template: "flat-lay-01", colour: "black" }, SAVED, "tile");
    expect(url).toBe("/api/files/templates/flat-lay-01/black?thumbnail=1");
  });

  it("keeps the colour on a tile, or a reel of one set draws eight identical pictures", () => {
    const black = pictureFor({ template: "flat-lay-01", colour: "black" }, null, "tile");
    const ivory = pictureFor({ template: "flat-lay-01", colour: "ivory" }, null, "tile");
    expect(black).not.toBe(ivory);
  });

  it("serves a shared asset as-is at full size -- it is already what Etsy gets", () => {
    expect(pictureFor("common-media/sizing.png", SAVED)).toBe(
      "/api/files/common-media/shop/sizing.png",
    );
  });

  it("addresses a shared asset by its full path under common-media/, extension and all", () => {
    /* A shared file may be a JPEG, and may sit in a subdirectory:
       the stem alone cannot say which file it is. */
    expect(pictureFor("common-media/charts/care.jpg", null)).toBe(
      "/api/files/common-media/shop/charts%2Fcare.jpg",
    );
  });

  it("escapes each segment of a shared asset's path, but not the slashes between", () => {
    expect(pictureFor("common-media/a b/c#d.png", null, "tile")).toBe(
      "/api/files/common-media/shop/a%20b%2Fc%23d.png?thumbnail=1",
    );
  });

  it("serves a shared asset's thumbnail for a tile", () => {
    expect(pictureFor("common-media/sizing.png", null, "tile")).toBe(
      "/api/files/common-media/shop/sizing.png?thumbnail=1",
    );
  });

  it("omits the colour for a fixed-scene template", () => {
    expect(pictureFor({ template: "rack-shot", colour: null }, null)).toBe(
      "/api/files/templates/rack-shot/",
    );
  });

  it("encodes a name that would otherwise break the path", () => {
    expect(pictureFor({ template: "a/b", colour: null }, null)).toContain("a%2Fb");
  });
});

describe("pictureFor a video or a listing's own file", () => {
  it("serves a video's file even for a tile -- the browser draws its poster, there is no thumbnail", () => {
    expect(pictureFor("common-media/videos/intro.mp4", null, "tile")).toBe(
      "/api/files/common-media/shop/videos%2Fintro.mp4",
    );
  });

  it("addresses a ./ ref under the listing it belongs to", () => {
    expect(pictureFor("./shots/back.png", null, "tile", "take-a-hike")).toBe(
      "/api/files/listings/take-a-hike/shots%2Fback.png?thumbnail=1",
    );
    expect(pictureFor("./close-up.MOV", null, "full", "take a hike")).toBe(
      "/api/files/listings/take%20a%20hike/close-up.MOV",
    );
  });

  it("has no picture for a ./ ref when there is no listing directory to find it in", () => {
    /* The editor's unnamed draft: a `./` ref names nothing yet. */
    expect(pictureFor("./close-up.mp4", null)).toBe("");
  });
});

describe("mediaKind", () => {
  it("calls a template entry an image: a render is a picture", () => {
    expect(mediaKind({ template: "flat-lay-01", colour: "black" })).toBe("image");
  });

  it("calls a file ref a video by its extension, in any case", () => {
    expect(mediaKind("common-media/intro.mp4")).toBe("video");
    expect(mediaKind("./IMG_1234.MOV")).toBe("video");
  });

  it("calls every other file ref an image", () => {
    expect(mediaKind("common-media/sizing.png")).toBe("image");
    expect(mediaKind("./shots/back.JPEG")).toBe("image");
  });
});

describe("templatePicture", () => {
  it("answers for a template the locator is offering but the listing has not taken", () => {
    expect(templatePicture("flat-lay-01", "moss", null)).toBe(
      "/api/files/templates/flat-lay-01/moss",
    );
  });

  it("agrees with pictureFor for the same template and colour", () => {
    expect(templatePicture("flat-lay-01", "black", SAVED)).toBe(
      pictureFor({ template: "flat-lay-01", colour: "black" }, SAVED),
    );
  });
});

describe("scenePath", () => {
  it("reports the file the server resolved, not one derived from the convention", () => {
    const prefixed: TemplateSummary = {
      ...FLAT_LAY,
      photos: [{ colour: "black", file: "mockup-templates/flat-lay-01/flat-lay-01-black.png" }],
    };
    expect(scenePath(prefixed, "flat-lay-01", "black")).toBe(
      "mockup-templates/flat-lay-01/flat-lay-01-black.png",
    );
  });

  it("uses the served path for an ordinary colour-matrix photo", () => {
    expect(scenePath(FLAT_LAY, "flat-lay-01", "ivory")).toBe(
      "mockup-templates/flat-lay-01/ivory.png",
    );
  });

  it("names the file the template would need for a colour it has no photo for", () => {
    expect(scenePath(FLAT_LAY, "flat-lay-01", "moss")).toBe(
      "mockup-templates/flat-lay-01/moss.png",
    );
  });

  it("falls back to the convention for a template the client has not loaded", () => {
    expect(scenePath(undefined, "flat-lay-01", "black")).toBe(
      "mockup-templates/flat-lay-01/black.png",
    );
  });

  it("names scene.png for a fixed-scene template", () => {
    expect(scenePath(undefined, "rack-shot", null)).toBe("mockup-templates/rack-shot/scene.png");
  });
});

describe("pictureFor in the listing-template editor", () => {
  /* UI doc §3: a listing template has no artwork, so its previews are
     rendered with a calibrator test design, and its `./` files are its own. */
  it("renders a template entry with a calibrator test design", () => {
    expect(
      pictureFor({ template: "flat-lay-01", colour: "black" }, { testDesign: "bundled-grid" }),
    ).toBe("/api/templates/flat-lay-01/design-preview?test_design=bundled-grid&colour=black");
  });

  it("serves a listing template's own file at full size", () => {
    expect(
      pictureFor("./assets/shots/back.png", null, "full", {
        kind: "listing-template",
        name: "tee",
      }),
    ).toBe("/api/files/listing-templates/tee/assets%2Fshots%2Fback.png");
  });

  it("draws an unsaved template's file from where its source still keeps it", () => {
    /* The *name it* state: `./assets/…` is only a plan until the save
       copies it. */
    const owner = {
      kind: "listing" as const,
      name: "take-a-hike",
      copies: { "./assets/shots/back.png": "./shots/back.png" },
    };
    expect(pictureFor("./assets/shots/back.png", null, "tile", owner)).toBe(
      "/api/files/listings/take-a-hike/shots%2Fback.png?thumbnail=1",
    );
  });
});

describe("galleryPicture", () => {
  const ENTRY = {
    id: "one",
    template: "flat-lay-01",
    colour: "black",
    layers: "./layers/one.yaml",
    sample: { id: "s1", proof: "p1" },
  };
  const SAVED_ENTRY = listingDetail({
    name: "pet-tee",
    media: [ENTRY],
    picture_versions: { one: { scene: "s1", layered: "l1" }, two: { scene: "s2" } },
  });
  const versions = (one: { scene: string; layered?: string }) => ({
    ...SAVED_ENTRY,
    picture_versions: { ...SAVED_ENTRY.picture_versions, one },
  });
  const ADDRESS = "/api/listings/pet-tee/scene-preview?template=flat-lay-01&colour=black";

  it("draws the layers of an image that has them, at the size asked for", () => {
    expect(galleryPicture(SAVED_ENTRY, ENTRY)).toBe(
      `${ADDRESS}&scale=editor&v=l1&entry=one&layers=1`,
    );
    expect(galleryPicture(SAVED_ENTRY, ENTRY, { size: "full" })).toBe(
      `${ADDRESS}&v=l1&entry=one&layers=1`,
    );
  });

  it("draws the bare mockup when asked, or when the image has no layers", () => {
    const bare = `${ADDRESS}&scale=editor&v=s1&entry=one`;
    expect(galleryPicture(SAVED_ENTRY, ENTRY, { layers: false })).toBe(bare);
    expect(galleryPicture(versions({ scene: "s1" }), ENTRY)).toBe(bare);
  });

  it("serves a file as an editor preview by default and as-is at full size", () => {
    expect(galleryPicture(SAVED_ENTRY, "common-media/sizing.png")).toBe(
      "/api/files/common-media/shop/sizing.png?editor=1",
    );
    expect(galleryPicture(SAVED_ENTRY, "common-media/sizing.png", { size: "full" })).toBe(
      pictureFor("common-media/sizing.png", null, "full"),
    );
    expect(galleryPicture(SAVED_ENTRY, "./back.png")).toBe(
      "/api/files/listings/pet-tee/back.png?editor=1",
    );
    expect(galleryPicture(SAVED_ENTRY, "./back.png", { size: "full" })).toBe(
      "/api/files/listings/pet-tee/back.png",
    );
  });

  it.each([
    ["the layers changed", versions({ scene: "s1", layered: "l2" }), true, false],
    ["the mockup under them changed", versions({ scene: "s3", layered: "l3" }), true, true],
    [
      "another image changed",
      {
        ...SAVED_ENTRY,
        picture_versions: { ...SAVED_ENTRY.picture_versions, two: { scene: "s9" } },
      },
      false,
      false,
    ],
    [
      "the listing was saved",
      { ...SAVED_ENTRY, modified_at: "2027-01-01T00:00:00Z" },
      false,
      false,
    ],
    ["its design hash changed", { ...SAVED_ENTRY, design_content_hash: "other" }, false, false],
  ])("has a new address only for what the picture shows: %s", (_what, saved, layered, bare) => {
    const moved = (options?: { layers: boolean }) =>
      galleryPicture(saved, ENTRY, options) !== galleryPicture(SAVED_ENTRY, ENTRY, options);
    expect([moved(), moved({ layers: false })]).toEqual([layered, bare]);
  });

  it("keeps its address while the page's own edits to the entry are unsaved", () => {
    const edited = { ...ENTRY, sample: { id: "s2", proof: "p1" } };
    expect(galleryPicture(SAVED_ENTRY, edited)).toBe(galleryPicture(SAVED_ENTRY, ENTRY));
  });

  it("names no entry the server hasn't saved", () => {
    const unsaved = { template: "flat-lay-01", colour: "black" };
    expect(galleryPicture(SAVED_ENTRY, unsaved)).toBe(`${ADDRESS}&scale=editor&v=`);
    expect(galleryPicture(SAVED_ENTRY, { ...unsaved, id: "new" })).not.toContain("entry=");
  });
});

describe("ownedTile", () => {
  it.each(["tile", "full"] as const)("draws each saved entry at %s size", (size) => {
    const first = { id: "first", template: "flat-lay-01", colour: "black" };
    const second = { ...first, id: "second" };
    const picture_versions = { first: { scene: "a" }, second: { scene: "b" } };
    const gallery = { name: "pet-tee", picture_versions };
    const source = { listing: "pet-tee", version: "saved", gallery };
    const urls = [first, second].map(
      (entry) => new URL(pictureFor(entry, source, size), "http://localhost"),
    );
    expect(urls.map((url) => url.pathname)).toEqual([
      "/api/listings/pet-tee/scene-preview",
      "/api/listings/pet-tee/scene-preview",
    ]);
    expect(urls.map((url) => url.searchParams.get("entry"))).toEqual(["first", "second"]);
  });
  /* A card's picture of one gallery entry, whoever's `./` files it names: a
     listing's while Save as listing template is still a draft, a listing
     template's own once it is saved. */
  it("draws a template entry as its bare thumbnail whoever owns it", () => {
    const entry = { template: "flat-lay-01", colour: "black" };
    expect(ownedTile(entry, { kind: "listing-template", name: "tee" })).toBe(
      "/api/files/templates/flat-lay-01/black?thumbnail=1",
    );
  });

  it("finds a local file in the listing template's own directory", () => {
    expect(ownedTile("./assets/shots/back.png", { kind: "listing-template", name: "tee" })).toBe(
      "/api/files/listing-templates/tee/assets%2Fshots%2Fback.png?thumbnail=1",
    );
  });

  it("finds a local file in the listing's directory", () => {
    expect(ownedTile("./shots/back.png", { kind: "listing", name: "take-a-hike" })).toBe(
      "/api/files/listings/take-a-hike/shots%2Fback.png?thumbnail=1",
    );
  });

  it("serves a shared file from common media", () => {
    expect(ownedTile("common-media/chart.png", { kind: "listing-template", name: "tee" })).toBe(
      "/api/files/common-media/shop/chart.png?thumbnail=1",
    );
  });
});

describe("a canvas image", () => {
  const CANVAS = { id: "canvas-2", canvas: "square" as const, layers: "./layers/canvas-2.yaml" };
  const SAVED = listingDetail({
    name: "pet-tee",
    media: [CANVAS],
    picture_versions: { "canvas-2": { scene: "c1", layered: "l1" } },
  });
  const ADDRESS = "/api/listings/pet-tee/canvas-preview?entry=canvas-2";

  it("is its layers over the blank canvas, or the blank canvas alone for the image editor", () => {
    expect(galleryPicture(SAVED, CANVAS)).toBe(`${ADDRESS}&scale=editor&v=l1`);
    expect(galleryPicture(SAVED, CANVAS, { layers: false })).toBe(
      `${ADDRESS}&scale=editor&v=c1&layers=0`,
    );
  });

  it("is named by its number", () => {
    expect(mediaLabel({ id: "canvas", canvas: "square" })).toBe("Canvas");
    expect(mediaLabel(CANVAS)).toBe("Canvas 2");
  });
});
