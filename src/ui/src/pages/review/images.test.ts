import { expect, it } from "vitest";
import { image, reviewListing } from "../../test/review";
import { arranged, called } from "./images";

const video = image("video", "Clip");
const ivory = image("colour", "Folded", "Ivory");
const guide = image("shared", "Size guide");
const cafe = image("photo", "Woman at a cafe", "Ivory");
const crimson = image("colour", "Folded", "Crimson");
const listing = reviewListing("after-rain", { images: [video, ivory, guide, cafe, crimson] });

it("puts photos and videos before colours, and what every listing shares last", () => {
  const { first, photos, colours, shared, shown } = arranged(listing);
  expect(first).toBe(ivory);
  expect(photos).toEqual([video, cafe]);
  expect(colours).toEqual([ivory, crimson]);
  expect(shared).toEqual([guide]);
  expect(shown).toEqual([video, cafe, ivory, crimson, guide]);
});

it("has a gallery of nothing but a video start with it", () => {
  expect(arranged({ ...listing, images: [video] }).first).toBe(video);
});

it("calls an image by what tells it apart", () => {
  const names = [ivory, crimson, cafe, video, guide].map((each) => called(each, ivory));
  expect(names).toEqual([
    "First image, Ivory",
    "Crimson",
    "Woman at a cafe, Ivory",
    "Clip",
    "Size guide",
  ]);
  expect(called(video, video)).toBe("First image");
});
