import { describe, expect, it } from "vitest";
import type { ListingSummary } from "../../types";
import { listingSummary } from "../../test/listings";
import { candidateNames } from "./batchDeployPresentation";

function summary(overrides: Partial<ListingSummary> = {}): ListingSummary {
  return listingSummary({
    name: "listing",
    status: "deployed",
    design: "bundled-grid",
    garment_profile: "tee",
    colour_count: 1,
    ...overrides,
  });
}

describe("candidate listing projections", () => {
  it("classifies add, edit, and remove candidates from local summaries", () => {
    const summaries = [
      summary({ name: "draft", status: "draft", etsy_listing_id: null }),
      summary({ name: "dirty", status: "dirty", etsy_listing_id: 1 }),
      summary({ name: "draft-existing", status: "draft", etsy_listing_id: 2 }),
      summary({ name: "published", status: "live", etsy_listing_id: 3, gestures: ["retire"] }),
      summary({ name: "retire", status: "pending-retire", gestures: ["retire"] }),
      summary({ name: "remove", status: "pending-delete" }),
    ];

    expect(candidateNames(summaries)).toEqual({
      add: ["draft"],
      edit: ["dirty", "draft-existing", "retire"],
      remove: ["remove"],
    });
  });
});
