import { describe, expect, it } from "vitest";
import type { MediaEntry } from "../../types";
import { galleryIds } from "./gallery";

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
