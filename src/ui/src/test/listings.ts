import { type Mock, vi } from "vitest";
import type {
  CommonCopySummary,
  CreateListingRequest,
  EtsySectionSummary,
  EtsySectionsResponse,
  GarmentProfileSummary,
  ListingDesignSummary,
  ListingDetail,
  ListingSummary,
  MediaFileSummary,
  PricingPlanSummary,
  WorkspaceSummary,
} from "../types";
import { type FakeApi, fakeApi, refusal } from "./api";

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
    fields: {},
    colors: ["black"],
    brief: "",
    kind: "stock",
    kind_locked: false,
    prices: {},
    price_overrides: {},
    pricing_plan: null,
    etsy: listingEtsy(),
    media: [],
    media_version: "v1",
    picture_versions: {},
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

type Answer<T> = Promise<T | Response>;
type Document = Record<string, unknown>;

/** The listings routes on the test's fake server, each answered by a handle a test changes or
 * reads, in the shape the client sent it. */
export interface FakeListings {
  /** `GET /api/listings`: none unless a test gives some. */
  listListings: Mock<() => Answer<ListingSummary[]>>;
  /** `GET /api/listings/{name}`. */
  getListing: Mock<(name: string) => Answer<ListingDetail>>;
  /** `PATCH /api/listings/{name}`. */
  patchListing: Mock<(name: string, patch: Document) => Answer<ListingDetail>>;
  /** `GET /api/listing-draft?kind=`. */
  getListingDraft: Mock<(kind: string) => Answer<ListingDetail>>;
  /** `POST /api/listing-draft`. */
  describeListingDraft: Mock<(document: Document) => Answer<ListingDetail>>;
  /** `POST /api/listings`. */
  createListing: Mock<(body: CreateListingRequest) => Answer<ListingDetail>>;
  /** `DELETE /api/listings/{name}`: gone (a 204) unless it answers the summary that stays. */
  deleteListing: Mock<(name: string) => Answer<ListingSummary | null>>;
  /** `POST /api/listings/{name}/rename`. */
  renameListing: Mock<(name: string, newName: string) => Answer<ListingDetail>>;
  /** `POST /api/listings/{name}/deleted-on-etsy`. */
  relinkDeletedListing: Mock<(name: string, choice: string) => Promise<Response | undefined>>;
  /** `GET /api/garment-profiles`. */
  listGarmentProfiles: Mock<() => Answer<GarmentProfileSummary[]>>;
  /** `GET /api/pricing-plans?garment_profile=`. */
  listPricingPlans: Mock<(garmentProfile: string) => Answer<PricingPlanSummary[]>>;
  /** `GET /api/common-media`. */
  listCommonMedia: Mock<() => Answer<MediaFileSummary[]>>;
  /** `GET /api/listings/{listing}/media-files`. */
  listListingMediaFiles: Mock<(listing: string) => Answer<MediaFileSummary[]>>;
  /** `GET /api/common-copy`. */
  listCommonCopy: Mock<() => Answer<CommonCopySummary[]>>;
  /** `GET /api/workspace`. */
  getWorkspace: Mock<() => Answer<WorkspaceSummary>>;
  /** `GET /api/listing-designs`. */
  listListingDesigns: Mock<() => Answer<ListingDesignSummary[]>>;
  /** `GET /api/etsy/sections`: unavailable unless a test says otherwise. */
  listEtsySections: Mock<() => Answer<EtsySectionsResponse>>;
  /** `POST /api/etsy/sections`. */
  createEtsySection: Mock<(title: string) => Answer<EtsySectionSummary>>;
}

let made: { server: FakeApi; listings: FakeListings } | null = null;

/**
 * The listings routes on the test's fake server: lists answer none, and a read or write of one
 * listing a 404, until a test says otherwise. One per test: every call in a test answers with
 * the same handles.
 */
export function fakeListings(): FakeListings {
  const server = fakeApi();
  if (made?.server === server) return made.listings;
  const gone = async () => refusal(404, "no listing given");
  const none = async () => [];
  const l: FakeListings = {
    listListings: vi.fn(none),
    getListing: vi.fn(gone),
    patchListing: vi.fn(gone),
    getListingDraft: vi.fn(gone),
    describeListingDraft: vi.fn(gone),
    createListing: vi.fn(gone),
    deleteListing: vi.fn(async () => null),
    renameListing: vi.fn(gone),
    relinkDeletedListing: vi.fn(async () => undefined),
    listGarmentProfiles: vi.fn(none),
    listPricingPlans: vi.fn(none),
    listCommonMedia: vi.fn(none),
    listListingMediaFiles: vi.fn(none),
    listCommonCopy: vi.fn(none),
    getWorkspace: vi.fn(gone),
    listListingDesigns: vi.fn(none),
    listEtsySections: vi.fn(async () => ({ available: false, sections: [] })),
    createEtsySection: vi.fn(gone),
  };
  const name = (params: Record<string, string | undefined>) => params.name ?? "";
  const field = (body: unknown, key: string) => String((body as Document)[key]);
  server
    .on("GET", "/api/listings", () => l.listListings())
    .on("POST", "/api/listings", ({ body }) => l.createListing(body as CreateListingRequest))
    .on("GET", "/api/listings/{name}", ({ params }) => l.getListing(name(params)))
    .on("PATCH", "/api/listings/{name}", ({ params, body }) =>
      l.patchListing(name(params), body as Document),
    )
    .on("DELETE", "/api/listings/{name}", async ({ params }) => {
      return (await l.deleteListing(name(params))) ?? new Response(null, { status: 204 });
    })
    .on("POST", "/api/listings/{name}/rename", ({ params, body }) =>
      l.renameListing(name(params), field(body, "new_name")),
    )
    .on("POST", "/api/listings/{name}/deleted-on-etsy", async ({ params, body }) => {
      return (await l.relinkDeletedListing(name(params), field(body, "choice"))) ?? {};
    })
    .on("GET", "/api/listing-draft", ({ query }) => l.getListingDraft(query.get("kind") ?? ""))
    .on("POST", "/api/listing-draft", ({ body }) =>
      l.describeListingDraft((body as { document: Document }).document),
    )
    .on("GET", "/api/garment-profiles", () => l.listGarmentProfiles())
    .on("GET", "/api/pricing-plans", ({ query }) =>
      l.listPricingPlans(query.get("garment_profile") ?? ""),
    )
    .on("GET", "/api/common-media", () => l.listCommonMedia())
    .on("GET", "/api/listings/{listing}/media-files", ({ params }) =>
      l.listListingMediaFiles(params.listing ?? ""),
    )
    .on("GET", "/api/common-copy", () => l.listCommonCopy())
    .on("GET", "/api/workspace", () => l.getWorkspace())
    .on("GET", "/api/listing-designs", () => l.listListingDesigns())
    .on("GET", "/api/etsy/sections", () => l.listEtsySections())
    .on("POST", "/api/etsy/sections", ({ body }) => l.createEtsySection(field(body, "title")));
  made = { server, listings: l };
  return l;
}
