import { expect, it } from "vitest";
import type { MediaEntry } from "../../../types";
import { imageNames, words } from "./imageNames";

const mockup = (template: string, colour: string | null): MediaEntry => ({
  id: `${template}-${colour}`,
  template,
  colour,
});

it("drops the product code the gallery's names share, and reads the rest as words", () => {
  const media: MediaEntry[] = [
    mockup("cc1717-woman-with-oversize-fit", "mustard"),
    "common-media/cc1717-closeup-then-video-size-guide.mp4",
    "common-media/cc1717-size-guide-male-and-female.png",
    { id: "canvas", canvas: "square" },
    mockup("cc1717-man-sitting-in-white-kitchen", "island-reef"),
    "common-media/custom-how-to-order-card.png",
  ];
  expect(imageNames(media)).toEqual([
    "Woman With Oversize Fit · Mustard",
    "Closeup Then Video Size Guide",
    "Size Guide Male And Female",
    "Canvas",
    "Man Sitting In White Kitchen · Island Reef",
    "Custom How To Order Card",
  ]);
});

it("keeps a code only one name carries, and words that are not a code", () => {
  expect(
    imageNames([mockup("cc1717-folded", "white"), mockup("woman-holding", null), "./woman-in.png"]),
  ).toEqual(["Cc1717 Folded · White", "Woman Holding", "Woman In"]);
});

it("keeps a name that is only the code", () => {
  expect(imageNames([mockup("g500", "black"), mockup("g500-hanging", "ivory")])).toEqual([
    "G500 · Black",
    "Hanging · Ivory",
  ]);
});

it("reads a slug as capitalised words", () => {
  expect(words("chalky-mint_tee  01")).toBe("Chalky Mint Tee 01");
});
