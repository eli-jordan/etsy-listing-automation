import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { listingDetail } from "../../test/listings";
import type { ListingDetail, MediaEntry } from "../../types";
import { galleryIds, useGallery } from "./gallery";

describe("galleryIds", () => {
  const black: MediaEntry = { id: "flat-lay-01-black", template: "flat-lay-01", colour: "black" };
  const unsaved: MediaEntry = { template: "flat-lay-01", colour: "ivory" };

  it("names a picture by its entry id, or its file, or its template and colour", () => {
    expect(galleryIds([black, "./size-guide.png", unsaved])).toEqual([
      "flat-lay-01-black",
      "./size-guide.png",
      "flat-lay-01 · ivory",
    ]);
  });

  it("keeps each picture's id when the gallery is reordered", () => {
    const before = galleryIds([black, "./size-guide.png", unsaved]);
    const after = galleryIds([unsaved, black, "./size-guide.png"]);
    expect(after).toEqual([before[2], before[0], before[1]]);
  });

  it("tells a repeated file's copies apart", () => {
    expect(galleryIds(["./a.png", "./a.png"])).toEqual(["./a.png", "./a.png #2"]);
  });
});

describe("useGallery", () => {
  it("keeps its items through an edit elsewhere in the listing, and not through one to the gallery", () => {
    const detail = listingDetail({ name: "take-a-hike", media: ["./a.png"] });
    const { result, rerender } = renderHook(
      (now: ListingDetail) => useGallery(now, undefined, undefined),
      {
        initialProps: detail,
      },
    );
    const before = result.current.items;
    rerender({ ...detail, etsy: { ...detail.etsy, title: "Another title" } });
    expect(result.current.items).toBe(before);
    rerender({ ...detail, media: ["./a.png", "./b.png"] });
    expect(result.current.items).toHaveLength(2);
  });
});
