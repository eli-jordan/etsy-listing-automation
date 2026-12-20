import { listingDesignThumbnailUrl } from "../../../api/listings";
import { mediaKind, refName } from "../../../media";
import { plural } from "../../../plural";
import type { Issue, IssueTab, ListingDetail } from "../../../types";
import { MAX_TAGS } from "../aiSeo/aiSeoTags";
import { isLinked } from "../artwork";
import { WHEN } from "../buyerMessages/model";
import { MAX_TITLE_LENGTH } from "../DetailsTab";
import { imagesWithIssues } from "../entryLayers";
import { planLabel, priceRange } from "../pricing";

/**
 * The Listing sections module: the parts of a listing, in order, which of them a kind of listing
 * has, and their names. A phone opens each on a screen of its own (spec R2); the desktop draws
 * Design in the strip above its tabs, and the rest as the tabs.
 */

/** The editor's tabs: the issue tabs, and Buyer messages, which no issue points at. */
export type Tab = IssueTab | "messages";

/** A part of the listing: the desktop's tabs, and Design. */
export type SectionId = "design" | Tab;

export const SECTION_LABEL: Record<SectionId, string> = {
  design: "Design",
  variants: "Variants",
  pricing: "Pricing",
  images: "Listing images",
  details: "Listing details",
  customisation: "Customisation",
  messages: "Buyer messages",
};

/** The desktop's tab names, where they are cased otherwise than the phone's. */
const TAB_LABEL: Partial<Record<Tab, string>> = {
  images: "Listing Images",
  details: "Listing Details",
};

const STOCK: readonly SectionId[] = ["design", "variants", "pricing", "images", "details"];
/** A custom listing's end with Customisation and Buyer messages; a stock listing never has them. */
const CUSTOM: readonly SectionId[] = [...STOCK, "customisation", "messages"];

export function sectionsFor(kind: ListingDetail["kind"]): readonly SectionId[] {
  return kind === "custom" ? CUSTOM : STOCK;
}

export function isSection(value: unknown): value is SectionId {
  return typeof value === "string" && value in SECTION_LABEL;
}

export function isTab(value: unknown): value is Tab {
  return isSection(value) && value !== "design";
}

/** The desktop's tabs: the sections but Design, in order. */
export function tabsFor(kind: ListingDetail["kind"]): readonly Tab[] {
  return sectionsFor(kind).filter(isTab);
}

export function tabLabel(id: Tab): string {
  return TAB_LABEL[id] ?? SECTION_LABEL[id];
}

/** The issues a section shows its badge for: warnings and blocks, never notes. */
export function sectionIssues(issues: readonly Issue[], id: SectionId): number {
  return issues.filter((issue) => issue.tab === id && issue.severity !== "info").length;
}

/** "n of m sections ready": a section is ready while no issue blocks it. */
export function readiness(issues: readonly Issue[], ids: readonly SectionId[]) {
  const blocked = new Set(issues.filter((i) => i.severity === "block").map((i) => i.tab));
  return { ready: ids.filter((id) => !blocked.has(id as IssueTab)).length, total: ids.length };
}

/** What a summary reads beside the listing itself. */
export interface SummaryFacts {
  /** The listing's garment profile, once loaded. */
  profile: { colors: Record<string, unknown>; sizes: readonly string[] } | null | undefined;
  /** A custom listing's sample count, once loaded. */
  samples: number | null;
  /** How many proofs those samples have, once loaded. */
  proofs: number | null;
  /** AI Mode has suggestions waiting for the seller's choice. */
  proposalWaiting: boolean;
  template: boolean;
}

function designSummary(detail: ListingDetail, facts: SummaryFacts): string {
  if (facts.template) return "Each PNG brings its own design";
  if (detail.kind === "custom") {
    return facts.samples === null
      ? "Designed per order"
      : `Designed per order · ${plural(facts.samples, "sample")}`;
  }
  return isLinked(detail.design) ? "One design" : "Light & dark designs";
}

function variantsSummary(detail: ListingDetail, facts: SummaryFacts): string {
  const on = detail.colors.length;
  const profile = facts.profile;
  if (!profile) return plural(on, "colour");
  const all = Object.keys(profile.colors).length;
  const sizes = profile.sizes.length > 0 ? ` · ${profile.sizes[0]}–${profile.sizes.at(-1)}` : "";
  return `${on} of ${all} colours${sizes}`;
}

function pricingSummary(detail: ListingDetail): string {
  const range = priceRange(detail.resolved_prices.map((price) => price.amount));
  if (range === null) return "No prices yet";
  const plan = detail.pricing_plan_name;
  return plan ? `${range} · ${planLabel(plan, detail.garment_profile)}` : range;
}

function imagesSummary(detail: ListingDetail): string {
  const images = detail.media.filter((entry) => mediaKind(entry) === "image").length;
  const flagged = imagesWithIssues(detail.issues).size;
  return flagged > 0
    ? `${plural(images, "image")} · ${flagged} to look at`
    : plural(images, "image");
}

function customisationSummary(detail: ListingDetail, facts: SummaryFacts): string {
  const questions = detail.custom?.questions.length ?? 0;
  const brief = (detail.custom?.brief ?? "").trim() !== "";
  const { samples, proofs } = facts;
  if (questions === 0 && !brief && !samples) return "Set up";
  const parts = [plural(questions, "question")];
  if (samples !== null) parts.push(plural(samples, "sample"));
  if (samples && proofs !== null) parts.push(plural(proofs, "proof"));
  return parts.join(" · ");
}

/** Every buyer message a custom listing sends, and how many it words itself rather than
 * following the shop default (a listing names only the messages it changes). */
function messagesSummary(detail: ListingDetail): string {
  const all = plural(Object.keys(WHEN).length, "message");
  const own = Object.keys(detail.custom?.messages ?? {}).length;
  return own === 0 ? `${all} · all shop default` : `${all} · ${own} customised`;
}

function detailsSummary(detail: ListingDetail, facts: SummaryFacts): string {
  if (facts.proposalWaiting) return "AI suggestions waiting";
  const { title, tags } = detail.etsy;
  return `${title.length}/${MAX_TITLE_LENGTH} title · ${tags.length}/${MAX_TAGS} tags`;
}

/** The Listing details row's second line: the start of the title. */
export function detailsTitle(detail: ListingDetail): string {
  return detail.etsy.title.trim() || "No title yet";
}

/** The Design row's pictures: the listing's design file, both of a light and dark pair, or a
 * custom listing's style reference (`styleUrl`, its thumbnail). A listing template has none:
 * its preview design is the Design section's own choice. */
export function designPictures(
  detail: ListingDetail,
  template: boolean,
  styleUrl: string | null,
): string[] {
  if (template) return [];
  if (detail.kind === "custom") return styleUrl === null ? [] : [styleUrl];
  const files = ["default", "on-light", "on-dark"].flatMap((key) => detail.design[key] ?? []);
  return [...new Set(files)].map((file) => listingDesignThumbnailUrl(refName(file)));
}

/** A section row's one line (interactions, *The listing page*). */
export function sectionSummary(id: SectionId, detail: ListingDetail, facts: SummaryFacts): string {
  switch (id) {
    case "design":
      return designSummary(detail, facts);
    case "variants":
      return variantsSummary(detail, facts);
    case "pricing":
      return pricingSummary(detail);
    case "images":
      return imagesSummary(detail);
    case "details":
      return detailsSummary(detail, facts);
    case "customisation":
      return customisationSummary(detail, facts);
    case "messages":
      return messagesSummary(detail);
  }
}
