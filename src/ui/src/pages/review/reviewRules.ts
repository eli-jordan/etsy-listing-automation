import type {
  BatchReview,
  ReviewImage,
  ReviewListing,
  ReviewSetupLine,
  SetupPart,
} from "../../api/batches";
import { words } from "../../words";
import { arranged } from "./images";

/** Etsy's most characters in a title. */
export const TITLE_MOST = 140;

/** Etsy's most tags on a listing, and characters in one. */
export const TAGS_MOST = 13;
const TAG_LONG = 20;

/** How the images the seller has to look at have come: `failed` once one of them did. */
export type Pictures = "loading" | "failed" | "loaded";

/** Which row of the spec's table (*The main button*) applies to a listing. */
export type Case =
  | { is: "approved" }
  /** Its garment, description or price isn't the batch's, and the seller hasn't said it may be. */
  | { is: "asks"; line: ReviewSetupLine }
  | { is: "flagged" }
  | { is: "words"; wrong: Wrong }
  /** Something else keeps it from Etsy; `where` in the editor that is. */
  | { is: "blocked"; where: string }
  | { is: "unloaded" }
  | { is: "loading" }
  | { is: "ready" };

/** Whether an image is flagged. One that has changed since isn't any more. */
export const hasFlag = (listing: ReviewListing, image: string) =>
  listing.flags.some((flag) => flag.image === image && !flag.changed);

/** Whether an image was flagged and is another picture since. */
export const hasChanged = (listing: ReviewListing, image: string) =>
  listing.flags.some((flag) => flag.image === image && flag.changed);

/** One every listing has isn't what is wrong with this one. */
export const canFlag = ({ kind }: ReviewImage) => kind !== "shared";

const isFlagged = (listing: ReviewListing) => listing.flags.some((flag) => !flag.changed);

const openLines = (listing: ReviewListing) => listing.setup.filter(({ state }) => state === "open");

const isAsked = (listing: ReviewListing) => openLines(listing).length > 0;
const isBlocked = ({ blocked }: ReviewListing) => blocked.length > 0;

type Wrong = "no title" | "no lead" | "long title";

/** The words Etsy wouldn't take, which the server lists among what blocks the listing. */
function wrongWords({ title, blocked }: ReviewListing): Wrong | null {
  if (isTooLong(title)) return "long title";
  if (blocked.some(({ part }) => part === "title")) return "no title";
  return blocked.some(({ part }) => part === "lead") ? "no lead" : null;
}

/** What is written in its place on the page. */
export type Field = "title" | "lead";

export const isTooLong = (title: string) => [...title].length > TITLE_MOST;

/** The listing as it is once these are saved. What it was blocked for that they mend is gone. */
export const withWords = (
  listing: ReviewListing,
  words: Partial<Pick<ReviewListing, "title" | "lead" | "tags">>,
): ReviewListing => ({
  ...listing,
  ...words,
  blocked: listing.blocked.filter(({ part }) => part === "other" || !words[part]),
});

/** *13 tags*, as what opens them says it. */
export function countOf({ length }: readonly string[]): string {
  if (length === 0) return "No tags";
  return length === 1 ? "1 tag" : `${length} tags`;
}

function whyNoTag(tags: readonly string[], tag: string): string | null {
  if (tags.some((each) => each.toLowerCase() === tag.toLowerCase()))
    return `"${tag}" is already there.`;
  if ([...tag].length > TAG_LONG) return `Etsy allows ${TAG_LONG} characters in a tag.`;
  return tags.length >= TAGS_MOST ? `Etsy allows ${TAGS_MOST} tags.` : null;
}

/** Tags with those in `text`, between commas, and what is left of it from the first that can't be
 * one, with the reason. */
export function addTags(
  tags: readonly string[],
  text: string,
): { tags: string[]; left: string; why: string | null } {
  const typed = text
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => tag !== "");
  const all = [...tags];
  for (const [at, tag] of typed.entries()) {
    const why = whyNoTag(all, tag);
    if (why !== null) return { tags: all, left: typed.slice(at).join(", "), why };
    all.push(tag);
  }
  return { tags: all, left: "", why: null };
}

const PICTURES: Record<Pictures, Case> = {
  loading: { is: "loading" },
  failed: { is: "unloaded" },
  loaded: { is: "ready" },
};

/** The first row that applies. The button, the keys and the last screen all go by it. */
export function caseOf(listing: ReviewListing, pictures: Pictures): Case {
  if (listing.reviewed) return { is: "approved" };
  // The server lists the parts in the order they are asked about.
  const [line] = openLines(listing);
  if (line) return { is: "asks", line };
  if (isFlagged(listing)) return { is: "flagged" };
  const wrong = wrongWords(listing);
  if (wrong) return { is: "words", wrong };
  const [other] = listing.blocked;
  if (other) return { is: "blocked", where: other.where };
  // Etsy takes none without images: they are still being read, after a title that kept them out.
  return PICTURES[listing.images.length === 0 ? "loading" : pictures];
}

export interface Button {
  /** `null` while the images are on their way. `write` puts the cursor in what is wrong. */
  does: "approve" | "next" | "write" | null;
  words: string;
}

/** The field that is written in when its words are wrong. */
export const fieldOf = (wrong: Wrong): Field => (wrong === "no lead" ? "lead" : "title");

const WRITE = {
  "no title": "Write a title first",
  "no lead": "Write the lead first",
  "long title": "Shorten the title first",
} as const;

/** What the main button says and does; `null` where a question stands in its place. `more`: another
 * listing waits. */
export function buttonOf(applies: Case, more: boolean): Button | null {
  switch (applies.is) {
    case "asks":
      return null;
    case "ready":
    case "loading":
      return {
        does: applies.is === "ready" ? "approve" : null,
        words: more ? "Approve and next" : "Approve and finish",
      };
    case "words":
      return { does: "write", words: WRITE[applies.wrong] };
    default:
      return { does: "next", words: more ? "Next" : "Finish" };
  }
}

/** What stands beside the main button, or `null`. */
export function besideOf(applies: Case): string | null {
  switch (applies.is) {
    case "approved":
      return "Approved";
    case "flagged":
      return "Held back until it's fixed";
    case "blocked":
      return `Can't go to Etsy yet: ${applies.where}`;
    case "unloaded":
      return "An image didn't load";
    default:
      return null;
  }
}

/** The seller flagged it, or something the review can't mend keeps it from Etsy: the review doesn't
 * come to it by itself. A flag on an image that has changed since holds nothing back, and words that
 * are missing are written when it is looked at. */
const isSetAside = (listing: ReviewListing) =>
  isFlagged(listing) || listing.blocked.some(({ part }) => part === "other");

/** The listings skipped on this visit, by row, with what was wrong with their words then: once that
 * is written, they wait again. */
export type Skipped = Readonly<Record<string, Wrong>>;

/** With a listing whose words the seller doesn't write now. */
export function skip(skipped: Skipped, listing: ReviewListing): Skipped {
  const wrong = wrongWords(listing);
  return wrong ? { ...skipped, [listing.row]: wrong } : skipped;
}

function isSkipped(listing: ReviewListing, skipped: Skipped) {
  const wrong = wrongWords(listing);
  return wrong !== null && skipped[listing.row] === wrong;
}

/** The first that is still to be looked at. An open setup question is asked while it is. */
export const firstWaiting = (listings: readonly ReviewListing[], skipped: Skipped) =>
  listings.find(
    (listing) => !listing.reviewed && !isSetAside(listing) && !isSkipped(listing, skipped),
  );

/** The listing *Next* goes to from the one at `at`: the nearest after it that waits, going round to
 * ones passed over earlier. None is left when only that one waits. */
export const nextWaiting = (listings: readonly ReviewListing[], at: number, skipped: Skipped) =>
  firstWaiting([...listings.slice(at + 1), ...listings.slice(0, at)], skipped);

/** What a part of the setup is called in a sentence. */
export const PART = { garment: "garment", description: "description", pricing: "price" } as const;

/** An answer to the question about a part, as its button says it. */
export interface Answer {
  /** What it writes; the full editor writes nothing by itself. */
  does: "batch" | "listing" | "editor";
  words: string;
  about: string | null;
}

/** The two answers there are, first and second. What can't be put on the listing from here is
 * changed in the full editor. */
export function answersOf(
  { name, about, offer_batch: offered }: ReviewSetupLine,
  batchs: Pick<BatchReview["setup"][SetupPart], "name" | "about">,
): [Answer, Answer] {
  const keep: Answer = { does: "listing", words: `Keep ${name}`, about };
  return offered
    ? [{ does: "batch", words: `Use ${batchs.name}`, about: batchs.about }, keep]
    : [keep, { does: "editor", words: "Full editor", about: null }];
}

/** What a part's answer did, beside its *Undo*. */
export const answeredSays = ({ name, state }: ReviewSetupLine) =>
  state === "kept" ? `${name} kept` : `Using ${name}`;

export interface Mark {
  sign: "approved" | "flagged" | "price" | "warning";
  says: string;
}

/** The sign on a listing's picture in the strip and the whole batch; `null` for one that is only
 * still to be looked at. */
export function markOf(listing: ReviewListing): Mark | null {
  if (listing.reviewed) return { sign: "approved", says: "approved" };
  if (isFlagged(listing)) return { sign: "flagged", says: "flagged" };
  const [line] = openLines(listing);
  if (line)
    return {
      sign: line.part === "pricing" ? "price" : "warning",
      says: `${PART[line.part]} to check`,
    };
  return isBlocked(listing) ? { sign: "warning", says: "can't go to Etsy yet" } : null;
}

export interface Needs {
  /** For the width of the count. */
  short: string;
  all: string;
}

const say = (count: number, one: string, many = one) =>
  count === 0 ? [] : [`${count} ${count === 1 ? one : many}`];

/** What the batch needs of the seller besides looking at it: *1 flagged, 1 price to check*. One
 * kind is short as it is, two are said in fewer words, and more only by how many listings. */
export function needsOf(listings: readonly ReviewListing[]): Needs {
  const left = listings.filter((listing) => !listing.reviewed);
  const count = (is: (listing: ReviewListing) => boolean) => left.filter(is).length;
  const asks = (part: SetupPart) =>
    say(
      count((listing) => openLines(listing).some((line) => line.part === part)),
      `${PART[part]} to check`,
      `${PART[part]}s to check`,
    );
  const flagged = say(count(isFlagged), "flagged");
  const blocked = count(isBlocked);
  const all = [
    ...flagged,
    ...asks("garment"),
    ...asks("description"),
    ...asks("pricing"),
    ...say(blocked, "can't go to Etsy"),
  ];
  const kinds = [...flagged, ...say(count(isAsked), "to check"), ...say(blocked, "not ready")];
  const needing = count((each) => isFlagged(each) || isAsked(each) || isBlocked(each));
  const several = kinds.length < 3 ? kinds : say(needing, "needs a look", "need a look");
  return { short: (all.length < 2 ? all : several).join(", "), all: all.join(", ") };
}

/** A picture on a listing's card on the last screen. */
export interface CardPicture {
  image: ReviewImage;
  state: "flagged" | "changed" | "unflagged" | "fine";
  /** `null` where something else is wrong and nothing is with the images. */
  says: string | null;
}

export interface CardButton {
  /** `pick`: the question has to be answered first. `null` while nothing can be approved. */
  does: "approve" | "pick" | "write" | "editor" | null;
  words: string;
}

/** What a listing that isn't approved shows and offers on the last screen. */
export interface Card {
  pictures: CardPicture[];
  /** The question about its setup. */
  line: ReviewSetupLine | null;
  /** What keeps it from Etsy, and the field that is written in to mend that. */
  trouble: { says: string; why: string[]; field: Field | null } | null;
  /** `null` while an image is flagged: each has its own buttons then. */
  button: CardButton | null;
}

const STATES: Record<CardPicture["state"], string> = {
  flagged: "Flagged",
  changed: "Image changed",
  unflagged: "Flag removed",
  fine: "Nothing flagged",
};

const TROUBLE = {
  "no title": { says: "No title yet", does: "Write it" },
  "no lead": { says: "No lead yet", does: "Write it" },
  "long title": { says: `The title is over ${TITLE_MOST} characters`, does: "Shorten it" },
} as const;

function troubleOf(
  listing: ReviewListing,
): { trouble: Card["trouble"]; button: CardButton } | null {
  const wrong = wrongWords(listing);
  if (wrong) {
    const { says, does } = TROUBLE[wrong];
    return {
      trouble: { says, why: [], field: fieldOf(wrong) },
      button: { does: "write", words: does },
    };
  }
  if (!isBlocked(listing)) return null;
  const why = listing.blocked.map(({ message }) => message);
  return {
    trouble: { says: "Can't go to Etsy yet", why, field: null },
    button: { does: "editor", words: "Open in full editor" },
  };
}

const APPROVES: Record<Pictures, CardButton> = {
  loaded: { does: "approve", words: "Approve" },
  loading: { does: null, words: "Approve" },
  failed: { does: null, words: "An image didn't load" },
};

/** The images a listing is judged by: those that were flagged, in the gallery's order, or its first
 * one. */
function picturesOf(
  listing: ReviewListing,
  unflagged: readonly string[],
): Omit<CardPicture, "says">[] {
  const stateOf = ({ id }: ReviewImage) => {
    if (hasFlag(listing, id)) return "flagged";
    if (hasChanged(listing, id)) return "changed";
    return unflagged.includes(id) ? "unflagged" : null;
  };
  const held = listing.images.flatMap((image) => {
    const state = stateOf(image);
    return state ? [{ image, state } as const] : [];
  });
  const { first } = arranged(listing);
  return held.length > 0 || !first ? held : [{ image: first, state: "fine" }];
}

/** Flags come first, then the question and what keeps the listing from Etsy, and only then *Approve*,
 * so whoever does what the card offers until it is gone has nothing left to do. `unflagged`: the
 * images whose flags were taken off on this visit. */
export function cardOf(
  listing: ReviewListing,
  pictures: Pictures,
  unflagged: readonly string[],
): Card {
  const flagged = isFlagged(listing);
  const found = flagged ? null : troubleOf(listing);
  const line = (!flagged && openLines(listing)[0]) || null;
  const pick: CardButton | null = line && {
    does: "pick",
    words: `Pick a ${PART[line.part]} first`,
  };
  const approve = APPROVES[listing.images.length === 0 ? "loading" : pictures];
  return {
    pictures: picturesOf(listing, unflagged).map((picture) => ({
      ...picture,
      says: found && picture.state === "fine" ? null : STATES[picture.state],
    })),
    line,
    trouble: found?.trouble ?? null,
    button: flagged ? null : (found?.button ?? pick ?? approve),
  };
}

/** Where the batch stands, each listing by what its card asks for first. */
export function headingOf(listings: readonly ReviewListing[]): string {
  const left = listings.filter((listing) => !listing.reviewed);
  const approved = listings.length - left.length;
  if (left.length === 0) return approved === 1 ? "1 approved" : `All ${approved} approved`;
  const flagged = left.filter(isFlagged);
  const sound = left.filter((listing) => !isFlagged(listing));
  const parts = sound.flatMap((listing) => openLines(listing)[0]?.part ?? []);
  const kinds = new Set(parts);
  const [part] = parts;
  const others = sound.filter((listing) => !isAsked(listing));
  const blocked = others.filter(isBlocked).length;
  return [
    ...say(approved, "approved"),
    ...say(flagged.length, "listing flagged", "listings flagged"),
    ...(part && kinds.size === 1
      ? say(parts.length, `${PART[part]} to check`, `${PART[part]}s to check`)
      : say(parts.length, "to check")),
    ...say(blocked, "can't go to Etsy"),
    ...say(others.length - blocked, "to approve"),
  ].join(", ");
}

export interface Sending {
  /** What the button reads, or why it can't be pressed. */
  words: string;
  can: boolean;
  /** Nothing is held back, so sending is what comes next. */
  isNext: boolean;
  /** What stays behind, and what goes with a setup of its own. */
  says: string[];
}

const several = (listings: readonly ReviewListing[]) =>
  listings.length < 3
    ? listings.map(({ name }) => words(name)).join(" and ")
    : `${listings.length} listings`;

function staysSays(left: readonly ReviewListing[]): string[] {
  if (left.length === 0) return [];
  const wrong = left.filter((each) => isFlagged(each) || isBlocked(each)).length;
  const isOne = left.length === 1;
  const fixed = isOne ? "until it's fixed" : "until they're fixed";
  const mixed = wrong < left.length ? "until they're ready" : fixed;
  return [
    `${several(left)} ${isOne ? "stays" : "stay"} here ${wrong === 0 ? "until approved" : mixed}.`,
  ];
}

function ownSetupSays(going: readonly ReviewListing[]): string[] {
  const own = ({ setup }: ReviewListing) => setup.filter(({ state }) => state !== "same");
  const kept = going.filter((listing) => own(listing).length > 0);
  const [first] = kept;
  if (!first) return [];
  if (kept.length > 1) return [`${several(kept)} keep their own setup.`];
  const [line, another] = own(first);
  return [`${words(first.name)} keeps ${line && !another ? line.name : "its own setup"}.`];
}

/** The way on to Etsy. It takes what a deploy of the batch does: the approved listings with
 * something new. */
export function sendOf(listings: readonly ReviewListing[]): Sending {
  const left = listings.filter((listing) => !listing.reviewed);
  const going = listings.filter(({ deployable }) => deployable);
  const isNext = left.length === 0;
  if (going.length === 0) {
    const isSent = left.length < listings.length;
    return {
      words: isSent ? "Nothing new to send" : "Nothing to send yet",
      can: false,
      isNext,
      says: [],
    };
  }
  const areNew = going.every((listing) => !listing.on_etsy);
  const [count = ""] = areNew
    ? say(going.length, "draft", "drafts")
    : say(going.length, "listing", "listings");
  return {
    words: `Send ${count} to Etsy`,
    can: true,
    isNext,
    says: [...staysSays(left), ...ownSetupSays(going)],
  };
}
