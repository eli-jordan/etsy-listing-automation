import { describe, expect, it } from "vitest";
import { planLabel, priceRange } from "./pricing";

describe("priceRange", () => {
  it("spans the lowest to the highest price in their currency", () => {
    expect(priceRange(["349 NOK", "402 NOK", "375 NOK"])).toBe("349–402 NOK");
  });

  it("gives one price when every size costs the same", () => {
    expect(priceRange(["282 NOK", "282 NOK"])).toBe("282 NOK");
  });

  it("is null with no prices to span", () => {
    expect(priceRange([])).toBeNull();
  });
});

describe("planLabel", () => {
  it("reads a plan's file name without the garment it is for", () => {
    expect(planLabel("medium-profit-comfort-colors-1717", "comfort-colors-1717")).toBe(
      "Medium profit",
    );
  });

  it("keeps a name that does not end in the garment", () => {
    expect(planLabel("tee-basic", "comfort-colors-1717")).toBe("Tee basic");
    expect(planLabel("tee-basic", "")).toBe("Tee basic");
  });

  it("keeps a name that is only the garment", () => {
    expect(planLabel("comfort-colors-1717", "comfort-colors-1717")).toBe("Comfort colors 1717");
  });
});
