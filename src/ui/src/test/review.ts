import { act, fireEvent } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";
import type {
  BatchReview,
  BatchRow,
  ReviewImage,
  ReviewListing,
  ReviewSetupLine,
} from "../api/batches";
import { withWords } from "../pages/review/reviewRules";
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

/** A video every listing has. */
export function sharedVideo(label: string): ReviewImage {
  const file = `common-media/${label.toLowerCase().replaceAll(" ", "-")}.mp4`;
  return { ...image("shared", label), id: file, entry: file };
}

const IMAGES = [
  image("colour", "Folded", "Ivory"),
  image("photo", "Woman at a cafe", "Ivory"),
  image("video", "Clip"),
  image("colour", "Folded", "Crimson"),
  image("shared", "Size guide"),
];

/** What the batch's listing template chose. */
const BATCHS: BatchReview["setup"] = {
  garment: {
    name: "Heavy tee",
    about: null,
    file: "garment-profiles/heavy-tee.yaml",
    facts: [{ label: "Sizes", value: "S to 3XL" }],
  },
  description: {
    name: "Everyday tee",
    about: null,
    file: "common-copy/everyday-tee.md",
    facts: [{ label: "Starts with", value: "Soft cotton\nRelaxed fit" }],
  },
  pricing: {
    name: "Standard tee",
    about: "$24.99",
    file: "pricing-plans/standard-tee.yaml",
    facts: [{ label: "S to 3XL", value: "$24.99" }],
  },
};

const SETUP: ReviewSetupLine[] = [
  { part: "garment", ...BATCHS.garment, state: "same", offer_batch: false },
  { part: "description", ...BATCHS.description, state: "same", offer_batch: true },
  { part: "pricing", ...BATCHS.pricing, state: "same", offer_batch: true },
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
    setup: BATCHS,
    listings,
    ...over,
  };
}

/** Serves `GET /api/batches/spring/review` with what `answer` gives at the time, and any other
 * batch's with a 404. No scene was drawn from stale digests,
 * and no deploy runs. */
export function serveReview(answer: () => BatchReview | Response) {
  return fakeApi()
    .on("GET", "/api/batches/{batch_id}/review", ({ params }) =>
      params["batch_id"] === "spring" ? answer() : refusal(404, "no such batch"),
    )
    .on("GET", "/api/listings/{name}/scene-preview/check", () => ({ changed: false }))
    .on("GET", "/api/runs", () => []);
}

type Row = Pick<BatchRow, "id" | "reviewed" | "deployable">;

const rowOf = ({ row, reviewed, deployable }: ReviewListing): Row => ({
  id: row,
  reviewed,
  deployable,
});

/** What a clip has where it was put: jsdom has no canvas to draw on. A browser leaves the canvas clear
 * for a frame it hasn't got. Change `now` for one that comes later. */
export function framesAre(now: "black" | "missing") {
  const frames = { now };
  const context = {
    drawImage: () => {},
    getImageData: () => ({ data: [0, 0, 0, frames.now === "black" ? 255 : 0] }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  return frames;
}

/** Gives every clip its frame at once, which nothing does in jsdom. */
function clipsCome() {
  const src = vi.spyOn(HTMLMediaElement.prototype, "src", "set");
  src.mockImplementation(function (this: HTMLMediaElement, address) {
    this.setAttribute("src", address);
    queueMicrotask(() => fireEvent.seeked(this));
  });
  framesAre("black");
  const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue(undefined);
  onTestFinished(() => [src, load].forEach((mock) => mock.mockRestore()));
}

/** Settled already, for `then` too: a chain of promises as long as the pictures a page holds goes on
 * after the `act` it began in, and what it changes last is outside it. */
export const AT_ONCE = {
  then(done: () => void) {
    done();
    return AT_ONCE;
  },
} as unknown as Promise<void>;

/** Has every picture held off the page be decoded at once, unless the test has its own way. */
function heldPicturesCome() {
  if (vi.isMockFunction(HTMLImageElement.prototype.decode)) return;
  const decode = vi.spyOn(HTMLImageElement.prototype, "decode").mockReturnValue(AT_ONCE);
  onTestFinished(() => decode.mockRestore());
}

type Part = ReviewSetupLine["part"];

/** Answers the setup's questions as the server does. It remembers what a listing had before it was
 * given the batch's, which `ask` puts back. */
function setupAnswers() {
  const had = new Map<string, ReviewSetupLine>();
  const batchs = review([]).setup;
  return (listing: ReviewListing, part: Part, choice: "batch" | "listing" | "ask") => {
    const key = `${listing.row} ${part}`;
    const answered = (line: ReviewSetupLine): ReviewSetupLine => {
      if (line.part !== part) return line;
      if (choice === "listing") return { ...line, state: "kept" };
      if (choice === "ask") return { ...(had.get(key) ?? line), state: "open" };
      had.set(key, line);
      return { ...line, ...batchs[part], state: "same" };
    };
    return { ...listing, setup: listing.setup.map(answered) };
  };
}

/** Serves the review of `listings` and takes its writes as the server does: an approval clears the
 * flags, and a flag the approval. `listings()` is what the server has now. */
export function serveBatch(listings: ReviewListing[]) {
  clipsCome();
  heldPicturesCome();
  let now = listings;
  const settled = setupAnswers();
  function change(row: string | undefined, over: (listing: ReviewListing) => ReviewListing) {
    now = now.map((listing) => (listing.row === row ? over(listing) : listing));
    return now.find((listing) => listing.row === row);
  }
  const server = serveReview(() => review(now))
    .on("PUT", "/api/batches/{batch_id}/rows/{row}/reviewed", ({ params, body }) => {
      const { reviewed } = body as { reviewed: boolean };
      change(params["row"], (listing) => ({
        ...listing,
        reviewed,
        deployable: reviewed,
        flags: reviewed ? [] : listing.flags,
      }));
      return { rows: now.map(rowOf) };
    })
    .on("PUT", "/api/batches/{batch_id}/rows/{row}/flags", ({ params, body }) => {
      const { image, flagged } = body as { image: string; flagged: boolean };
      return change(params["row"], (listing) => ({
        ...listing,
        reviewed: listing.reviewed && !flagged,
        flags: [
          ...listing.flags.filter((flag) => flag.image !== image),
          ...(flagged ? [{ image, changed: false }] : []),
        ],
      }));
    })
    .on("PUT", "/api/batches/{batch_id}/rows/{row}/setup", ({ params, body }) => {
      const { part, choice } = body as { part: Part; choice: "batch" | "listing" | "ask" };
      return change(params["row"], (listing) => settled(listing, part, choice));
    });
  server.on("PUT", "/api/batches/{batch_id}/rows/{row}/words", ({ params, body }) =>
    change(params["row"], (listing) => withWords(listing, body as Partial<ReviewListing>)),
  );
  return { server, listings: () => now, change };
}

/** Has every picture on the page arrive, which nothing does in jsdom. */
export function picturesCome(): void {
  document.querySelectorAll("img").forEach((picture) => fireEvent.load(picture));
}

/** Time passes, with the clock of `vi.useFakeTimers`. */
export const passes = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The listing on screen comes whole, and is looked at for as long as the main button asks before
 * it takes a press. */
export async function lookedAt(): Promise<void> {
  picturesCome();
  await passes(460);
}
