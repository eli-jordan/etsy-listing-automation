import { expect, it } from "vitest";
import { listingDetail } from "../../test/listings";
import type { ListingDetail } from "../../types";
import { listingDocument } from "./listingDocument";

it("keeps template positions in editor saves", () => {
  const positions: ListingDetail["template_positions"] = {
    flat: {
      bounding_box: [
        { x: 10, y: 20 },
        { x: 110, y: 20 },
        { x: 110, y: 220 },
        { x: 10, y: 220 },
      ],
    },
  };
  expect(
    listingDocument(listingDetail({ template_positions: positions })).template_positions,
  ).toEqual(positions);
});

it("carries a cleared position so the server can remove it", () => {
  expect(listingDocument(listingDetail({ template_positions: null }))).toHaveProperty(
    "template_positions",
    null,
  );
});

const CUSTOM: NonNullable<ListingDetail["custom"]> = {
  brief: "A badge",
  style_reference: null,
  messages: {},
  questions: [],
  proofs: [{ model: "gpt-image-2" }],
  proof_mockup: null,
};

it("writes no kind or custom block for a stock listing that never had one", () => {
  const document = listingDocument(listingDetail());
  expect(document).not.toHaveProperty("kind");
  expect(document).not.toHaveProperty("custom");
});

it("keeps the setup of a listing that went back to one design file", () => {
  expect(listingDocument(listingDetail({ kind: "stock", custom: CUSTOM }))).toMatchObject({
    kind: "stock",
    custom: CUSTOM,
  });
});
