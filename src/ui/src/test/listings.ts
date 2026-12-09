import type { ListingDetail, ListingSummary } from "../types";

/** The limits every editor payload carries (`schemas.py`'s `EtsyLimits`). */
export const ETSY_LIMITS = { title: 140, tags: 13, question_text: 256 };

type EtsyBlock = ListingDetail["etsy"];

/** An empty Etsy block: no title, lead, tags, section or profiles. Scenarios
 * name the fields they depend on. */
export function listingEtsy(over: Partial<EtsyBlock> = {}): EtsyBlock {
  return {
    title: "",
    description: { lead: "", text: null, ref: null },
    tags: [],
    variation_images: null,
    renewal: null,
    section: null,
    shipping_profile: null,
    ...over,
  };
}

/** A saved, never-deployed `take-a-hike` draft on one black Comfort Colors
 * 1717 with a default design and nothing else filled in.
 *
 * Each test file wraps this with the facts its scenarios share (a pricing
 * plan, a brief, deployed ids), so the overrides stay visible beside the
 * cases that rely on them. */
export function listingDetail(over: Partial<ListingDetail> = {}): ListingDetail {
  return {
    garment_profile: "comfort-colors-1717",
    design: { default: "designs/take-a-hike.png" },
    printify_placement: {},
    colors: ["black"],
    brief: "",
    kind: "stock",
    kind_locked: false,
    prices: {},
    price_overrides: {},
    pricing_plan: null,
    etsy: listingEtsy(),
    media: [],
    name: "take-a-hike",
    modified_at: "2026-09-17T10:00:00Z",
    status: "draft",
    issues: [],
    field_errors: {},
    etsy_listing_id: null,
    printify_product_id: null,
    pricing_plan_name: null,
    resolved_prices: [],
    gestures: [],
    description_composed: "",
    limits: ETSY_LIMITS,
    ...over,
  };
}

/** A stock `take-a-hike` draft in two colours of Comfort Colors 1717, as the listings list
 * shows it, with no issues. */
export function listingSummary(over: Partial<ListingSummary> = {}): ListingSummary {
  return {
    name: "take-a-hike",
    garment_profile: "comfort-colors-1717",
    design: "take-a-hike",
    colour_count: 2,
    kind: "stock",
    status: "draft",
    issue_counts: { block: 0, warn: 0 },
    gestures: [],
    ...over,
  };
}
