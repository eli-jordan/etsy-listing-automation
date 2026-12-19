import { describe, expect, it } from "vitest";
import { listingDetail } from "../../../test/listings";
import type { Issue } from "../../../types";
import { readiness, sectionsFor, sectionSummary, type SummaryFacts } from "./sections";

/** The phone listing page's section rows (interactions, *The listing page*). */

const FACTS: SummaryFacts = {
  profile: { colors: { black: "dark", ivory: "light", sage: "light" }, sizes: ["S", "M", "3XL"] },
  samples: null,
  proposalWaiting: false,
  template: false,
};

describe("the sections of a listing", () => {
  it("are Design first, then the desktop's tabs, with the custom ones only for a custom listing", () => {
    expect(sectionsFor("stock")).toEqual(["design", "variants", "pricing", "images", "details"]);
    expect(sectionsFor("custom")).toEqual([
      "design",
      "variants",
      "pricing",
      "images",
      "details",
      "customisation",
      "messages",
    ]);
  });

  it("count as ready while no issue blocks them", () => {
    const issues = [
      { severity: "block", tab: "pricing", where: "Pricing", message: "No pricing plan" },
      { severity: "warn", tab: "details", where: "Tags", message: "No tags" },
      { severity: "info", tab: "images", where: "Video", message: "No audio" },
    ] as Issue[];
    expect(readiness(issues, sectionsFor("stock"))).toEqual({ ready: 4, total: 5 });
  });
});

describe("a section's summary line", () => {
  it("says how a stock listing is designed", () => {
    const one = listingDetail({ design: { default: "designs/a.png" } });
    const split = listingDetail({
      design: { "on-light": "designs/a.png", "on-dark": "designs/b.png" },
    });
    expect(sectionSummary("design", one, FACTS)).toBe("One design");
    expect(sectionSummary("design", split, FACTS)).toBe("Light & dark designs");
  });

  it("counts a custom listing's samples once they load", () => {
    const custom = listingDetail({ kind: "custom" });
    expect(sectionSummary("design", custom, FACTS)).toBe("Designed per order");
    expect(sectionSummary("design", custom, { ...FACTS, samples: 7 })).toBe(
      "Designed per order · 7 samples",
    );
  });

  it("gives the colours on sale out of the garment's, and its size range", () => {
    const detail = listingDetail({ colors: ["black", "ivory"] });
    expect(sectionSummary("variants", detail, FACTS)).toBe("2 of 3 colours · S–3XL");
    expect(sectionSummary("variants", detail, { ...FACTS, profile: null })).toBe("2 colours");
  });

  it("gives the price range and the pricing plan", () => {
    const detail = listingDetail({
      resolved_prices: [
        { size: "S", amount: "349 NOK" },
        { size: "3XL", amount: "402 NOK" },
      ],
      garment_profile: "comfort-colors-1717",
      pricing_plan_name: "medium-profit-comfort-colors-1717",
    });
    // The plan by the name its picker shows, not its file name.
    expect(sectionSummary("pricing", detail, FACTS)).toBe("349–402 NOK · Medium profit");
    const flat = listingDetail({ resolved_prices: [{ size: "S", amount: "349 NOK" }] });
    expect(sectionSummary("pricing", flat, FACTS)).toBe("349 NOK");
    expect(sectionSummary("pricing", listingDetail(), FACTS)).toBe("No prices yet");
  });

  it("counts the images, not the video, and those an issue names", () => {
    const detail = listingDetail({
      media: [{ template: "flat-lay-01", colour: "black" }, "./clip.mp4", "./size-guide.png"],
      issues: [{ severity: "warn", tab: "images", where: "Images", message: "Image 3: too small" }],
    });
    expect(sectionSummary("images", detail, FACTS)).toBe("2 images · 1 to look at");
    expect(sectionSummary("images", listingDetail(), FACTS)).toBe("0 images");
  });

  it("starts the title, or says AI suggestions are waiting", () => {
    const base = listingDetail();
    const detail = listingDetail({ etsy: { ...base.etsy, title: "Take a hike tee" } });
    expect(sectionSummary("details", detail, FACTS)).toBe("Take a hike tee");
    expect(sectionSummary("details", detail, { ...FACTS, proposalWaiting: true })).toBe(
      "AI suggestions waiting",
    );
    expect(
      sectionSummary("details", listingDetail({ etsy: { ...base.etsy, title: "" } }), FACTS),
    ).toBe("No title yet");
  });

  it("counts a custom listing's questions and messages", () => {
    const unset = listingDetail({
      kind: "custom",
      custom: { brief: "", questions: [], messages: {} },
    });
    expect(sectionSummary("customisation", unset, FACTS)).toBe("Set up");
    expect(sectionSummary("messages", unset, FACTS)).toBe("0 messages");
    const set = listingDetail({
      kind: "custom",
      custom: {
        brief: "Bold ink lines",
        questions: [{ id: "pet", label: "Your pet's name" }],
        messages: { thanks: { text: "Thanks!" } },
      },
    } as never);
    expect(sectionSummary("customisation", set, FACTS)).toBe("1 question · style brief set");
    expect(sectionSummary("messages", set, FACTS)).toBe("1 message");
  });

  it("says a template's design comes from each batch's PNGs", () => {
    expect(sectionSummary("design", listingDetail(), { ...FACTS, template: true })).toBe(
      "Each PNG brings its own design",
    );
  });
});
