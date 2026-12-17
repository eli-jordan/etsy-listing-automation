import { describe, expect, it } from "vitest";
import { listingDesign, mockupPreviewUrl, orderDesign } from "./mockupPreviews";

/* The picker's design is a workspace path the preview route accepts: an order's picture,
   named as the order page names it for `orderImageUrl`, or an image of a listing. */

describe("a mockup design's path", () => {
  it("names an order's version from the order folder", () => {
    expect(orderDesign(4271093384, "versions/v2.png")).toBe("orders/4271093384/versions/v2.png");
  });

  it("names a listing's sample from the listing folder", () => {
    expect(listingDesign("western-pet", "samples/s1/proof.png")).toBe(
      "listings/western-pet/samples/s1/proof.png",
    );
  });

  it("travels to the preview route as one query value", () => {
    const url = new URL(
      mockupPreviewUrl(orderDesign(42, "versions/a b.png"), "folded", "ivory", null),
      "https://app.test",
    );
    expect(url.searchParams.get("design")).toBe("orders/42/versions/a b.png");
    expect(url.searchParams.has("position")).toBe(false);
    expect(url.searchParams.has("scale")).toBe(false);
  });

  it("carries scale and version tokens when asked for a tile or editor preview", () => {
    const tile = new URL(
      mockupPreviewUrl(orderDesign(42, "versions/v1.png"), "folded", "ivory", null, {
        scale: "tile",
        version: "2026-12-02T14:10:00Z",
      }),
      "https://app.test",
    );
    expect(tile.searchParams.get("scale")).toBe("tile");
    expect(tile.searchParams.get("v")).toBe("2026-12-02T14:10:00Z");
  });
});
