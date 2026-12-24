import type { BatchReview, ReviewImage, ReviewListing, ReviewSetupLine } from "../api/batches";
import { fakeApi, refusal } from "./api";

/** An image of a mockup, or of a file for a `video` and a `shared` one. */
export function image(kind: ReviewImage["kind"], label: string, colour?: string): ReviewImage {
  const slug = [label, colour].filter(Boolean).join("-").toLowerCase().replaceAll(" ", "-");
  const file = kind === "video" ? `./${slug}.mp4` : `common-media/${slug}.png`;
  const isFile = kind === "video" || kind === "shared";
  return {
    id: isFile ? file : slug,
    entry: isFile ? file : { template: slug, colour: null, id: slug },
    kind,
    label,
    colour: colour ?? null,
    editable: !isFile,
    print: null,
  };
}

const IMAGES = [
  image("colour", "Folded", "Ivory"),
  image("photo", "Woman at a cafe", "Ivory"),
  image("video", "Clip"),
  image("colour", "Folded", "Crimson"),
  image("shared", "Size guide"),
];

const SETUP: ReviewSetupLine[] = [
  { part: "garment", name: "Heavy tee", about: null, state: "same", offer_batch: false },
  { part: "description", name: "Everyday tee", about: null, state: "same", offer_batch: true },
  { part: "pricing", name: "Standard tee", about: "$24.99", state: "same", offer_batch: true },
];

/** The batch's setup, but for the parts given. */
export const setupWith = (
  over: Partial<Record<ReviewSetupLine["part"], Partial<ReviewSetupLine>>>,
): ReviewSetupLine[] => SETUP.map((line) => ({ ...line, ...over[line.part] }));

/** A listing of the batch, whose row's id is `row-<name>`. */
export function reviewListing(name: string, over: Partial<ReviewListing> = {}): ReviewListing {
  const images = over.images ?? IMAGES;
  const mockups = images.filter((each) => typeof each.entry === "object");
  return {
    row: `row-${name}`,
    name,
    title: `The title of ${name}`,
    lead: `The lead of ${name}`,
    tags: ["one tag"],
    reviewed: false,
    deployable: false,
    on_etsy: false,
    blocked: [],
    setup: SETUP,
    flags: [],
    images,
    picture_versions: Object.fromEntries(
      mockups.map(({ id }) => [id, { scene: `scene-${name}`, layered: null }]),
    ),
    ...over,
  };
}

export function review(listings: ReviewListing[], over: Partial<BatchReview> = {}): BatchReview {
  return {
    id: "spring",
    label: "Cottage & trail, spring",
    listing_template: "everyday-tee",
    drafting: 0,
    setup: {
      garment: { name: "Heavy tee", about: null },
      description: { name: "Everyday tee", about: null },
      pricing: { name: "Standard tee", about: "$24.99" },
    },
    listings,
    ...over,
  };
}

/** Serves `GET /api/batches/spring/review` with what `answer` gives at the time, and any other
 * batch's with a 404. No scene was drawn from stale digests. */
export function serveReview(answer: () => BatchReview | Response) {
  return fakeApi()
    .on("GET", "/api/batches/{batch_id}/review", ({ params }) =>
      params["batch_id"] === "spring" ? answer() : refusal(404, "no such batch"),
    )
    .on("GET", "/api/listings/{name}/scene-preview/check", () => ({ changed: false }));
}
