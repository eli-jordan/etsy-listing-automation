import { describe, expect, it } from "vitest";
import { listingDetail } from "../../../test/listings";
import type { Issue } from "../../../types";
import {
  detailsTitle,
  readiness,
  sectionIssues,
  sectionsFor,
  sectionSummary,
  type SummaryFacts,
  tabLabel,
  tabsFor,
} from "./sections";

/** The phone listing page's section rows (interactions, *The listing page*). */

const FACTS: SummaryFacts = {
  profile: { colors: { black: "dark", ivory: "light", sage: "light" }, sizes: ["S", "M", "3XL"] },
  samples: null,
  proofs: null,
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

  it("are the desktop's tabs but Design, named as the desktop names them", () => {
    expect(tabsFor("stock").map(tabLabel)).toEqual([
      "Variants",
      "Pricing",
      "Listing Images",
      "Listing Details",
    ]);
    expect(tabsFor("custom").map(tabLabel)).toEqual([
      "Variants",
      "Pricing",
      "Listing Images",
      "Listing Details",
      "Customisation",
      "Buyer messages",
    ]);
  });

  it("badge their warnings and blocks, never notes", () => {
    const issues = [
      { severity: "block", tab: "pricing", where: "", message: "" },
      { severity: "warn", tab: "pricing", where: "", message: "" },
      { severity: "info", tab: "pricing", where: "", message: "" },
    ] as Issue[];
    expect(sectionIssues(issues, "pricing")).toBe(2);
    expect(sectionIssues(issues, "details")).toBe(0);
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

  it("counts the title's characters and the tags against Etsy's limits", () => {
    const base = listingDetail();
    const detail = listingDetail({
      etsy: { ...base.etsy, title: "Take a hike tee", tags: ["hiking", "outdoors"] },
    });
    expect(sectionSummary("details", detail, FACTS)).toBe("15/140 title · 2/13 tags");
    expect(sectionSummary("details", detail, { ...FACTS, proposalWaiting: true })).toBe(
      "AI suggestions waiting",
    );
  });

  it("starts the title under the counts", () => {
    const base = listingDetail();
    const detail = listingDetail({ etsy: { ...base.etsy, title: "Take a hike tee" } });
    expect(detailsTitle(detail)).toBe("Take a hike tee");
    expect(detailsTitle(listingDetail({ etsy: { ...base.etsy, title: " " } }))).toBe(
      "No title yet",
    );
  });

  it("counts a custom listing's questions, samples and proofs", () => {
    const unset = listingDetail({
      kind: "custom",
      custom: { brief: "", questions: [], messages: {} },
    });
    expect(sectionSummary("customisation", unset, FACTS)).toBe("Set up");
    const set = listingDetail({
      kind: "custom",
      custom: {
        brief: "Bold ink lines",
        questions: [
          { id: "pet", label: "Your pet's name" },
          { id: "photo", label: "Your pet's photo" },
        ],
        messages: {},
      },
    } as never);
    expect(sectionSummary("customisation", set, FACTS)).toBe("2 questions");
    expect(sectionSummary("customisation", set, { ...FACTS, samples: 2, proofs: 4 })).toBe(
      "2 questions · 2 samples · 4 proofs",
    );
    expect(sectionSummary("customisation", set, { ...FACTS, samples: 0, proofs: 0 })).toBe(
      "2 questions · 0 samples",
    );
  });

  it("counts every buyer message, and those this listing writes itself", () => {
    const shop = listingDetail({
      kind: "custom",
      custom: { brief: "", questions: [], messages: {} },
    });
    expect(sectionSummary("messages", shop, FACTS)).toBe("7 messages · all shop default");
    const own = listingDetail({
      kind: "custom",
      custom: {
        brief: "",
        questions: [],
        messages: { proof: { text: "Here it is" }, reminder: { ref: "common/nudge.md" } },
      },
    } as never);
    expect(sectionSummary("messages", own, FACTS)).toBe("7 messages · 2 customised");
  });

  it("says a template's design comes from each batch's PNGs", () => {
    expect(sectionSummary("design", listingDetail(), { ...FACTS, template: true })).toBe(
      "Each PNG brings its own design",
    );
  });
});
