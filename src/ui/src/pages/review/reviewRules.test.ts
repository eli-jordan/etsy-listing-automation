import { describe, expect, it } from "vitest";
import type { ReviewListing, ReviewSetupLine } from "../../api/batches";
import { reviewListing, setupWith } from "../../test/review";
import {
  addTags,
  answersOf,
  besideOf,
  buttonOf,
  caseOf,
  firstWaiting,
  markOf,
  needsOf,
  nextWaiting,
  type Pictures,
  withWords,
} from "./reviewRules";

const flag = (changed = false) => ({ image: "folded-ivory", changed });
const blocked = (part: "title" | "lead" | "other", where = "Details") => ({
  part,
  where,
  message: `Something about ${where}.`,
});

const APPROVED = { reviewed: true };
const ASKS = { setup: setupWith({ pricing: { state: "open" } }) };
const FLAGGED = { flags: [flag()] };
const NO_TITLE = { title: "", blocked: [blocked("title")] };
const NO_LEAD = { lead: "", blocked: [blocked("lead")] };
const LONG_TITLE = { title: "x".repeat(141), blocked: [blocked("title")] };
const BLOCKED = { blocked: [blocked("other", "Listing Images")] };

const of = (over: Partial<ReviewListing>, pictures: Pictures = "loaded") =>
  caseOf(reviewListing("moth", over), pictures);

/** The table of the spec's *The main button*, one row of it a line. */
describe("the main button", () => {
  it.each([
    ["is approved", APPROVED, "loaded", "approved", "Next", "Approved"],
    ["has a setup question open", ASKS, "loaded", "asks", null, null],
    ["is flagged", FLAGGED, "loaded", "flagged", "Next", "Held back until it's fixed"],
    ["has no title", NO_TITLE, "loaded", "words", "Write a title first", null],
    ["has no lead", NO_LEAD, "loaded", "words", "Write the lead first", null],
    [
      "has a title over 140 characters",
      LONG_TITLE,
      "loaded",
      "words",
      "Shorten the title first",
      null,
    ],
    [
      "can't go to Etsy for another reason",
      BLOCKED,
      "loaded",
      "blocked",
      "Next",
      "Can't go to Etsy yet: Listing Images",
    ],
    ["has an image that didn't load", {}, "failed", "unloaded", "Next", "An image didn't load"],
    ["has none of these", {}, "loaded", "ready", "Approve and next", null],
  ] as const)("of a listing that %s", (_, over, pictures, is, words, beside) => {
    const applies = of(over, pictures);
    expect(applies.is).toBe(is);
    expect(buttonOf(applies, true)?.words ?? null).toBe(words);
    expect(besideOf(applies)).toBe(beside);
  });

  it("approves only a listing that has none of these", () => {
    expect(buttonOf(of({}), true)?.does).toBe("approve");
    for (const over of [APPROVED, FLAGGED, BLOCKED])
      expect(buttonOf(of(over), true)?.does).toBe("next");
    for (const over of [NO_TITLE, NO_LEAD, LONG_TITLE])
      expect(buttonOf(of(over), true)?.does).toBe("write");
    expect(buttonOf(of({}, "failed"), true)?.does).toBe("next");
  });

  it("does nothing while the images are on their way", () => {
    expect(buttonOf(of({}, "loading"), true)).toEqual({ does: null, words: "Approve and next" });
    expect(buttonOf(of(APPROVED, "loading"), true)?.does).toBe("next");
  });

  it("finishes when no other listing waits", () => {
    expect(buttonOf(of(APPROVED), false)?.words).toBe("Finish");
    expect(buttonOf(of({}), false)?.words).toBe("Approve and finish");
  });

  it.each([
    ["approved, not asked", { ...ASKS, ...APPROVED }, "loaded", "approved"],
    ["asked, though flagged", { ...FLAGGED, ...ASKS }, "loaded", "asks"],
    ["flagged, though without a title", { ...NO_TITLE, ...FLAGGED }, "loaded", "flagged"],
    [
      "without a title, though blocked besides",
      { title: "", blocked: [blocked("other"), blocked("title")] },
      "loaded",
      "words",
    ],
    ["blocked, though an image failed", BLOCKED, "failed", "blocked"],
  ] as const)("goes by the first row that applies: %s", (_, over, pictures, is) => {
    expect(of(over as Partial<ReviewListing>, pictures).is).toBe(is);
  });

  it("asks about the garment, then the description, then the price", () => {
    const all = setupWith({
      garment: { state: "open" },
      description: { state: "open" },
      pricing: { state: "open" },
    });
    expect(of({ setup: all })).toEqual({ is: "asks", line: all[0] });
    expect(of({ setup: all.slice(1) })).toEqual({ is: "asks", line: all[1] });
  });

  it("asks nothing about a part the seller kept, or an image that has changed since", () => {
    const setup = setupWith({ pricing: { state: "kept" } });
    expect(of({ setup, flags: [flag(true)] }).is).toBe("ready");
  });

  it("counts a title's characters as Etsy does, an emoji as one", () => {
    expect(of({ title: "🌲".repeat(140) }).is).toBe("ready");
  });
});

describe("a listing with other words", () => {
  const read = (over: Partial<ReviewListing>) => reviewListing("moth", over);

  it("isn't blocked by what they mend, and still is by the rest", () => {
    const listing = read({
      ...NO_TITLE,
      blocked: [blocked("title"), blocked("lead"), blocked("other")],
    });
    const mended = withWords(listing, { title: "A title" });
    expect(mended.title).toBe("A title");
    expect(mended.blocked.map(({ part }) => part)).toEqual(["lead", "other"]);
    expect(withWords(listing, { tags: [] }).blocked).toEqual(listing.blocked);
  });

  it("has nothing to approve until its images are read, where a long title kept them out", () => {
    const mended = withWords(read({ ...LONG_TITLE, images: [], setup: [] }), { title: "Short" });
    expect(caseOf(mended, "loaded")).toEqual({ is: "loading" });
  });
});

describe("tags being added", () => {
  const add = (text: string, tags = ["moth shirt"]) => addTags(tags, text);

  it("are taken one by one between commas, without the room around them", () => {
    expect(add(" moon tee ,, witchy gift,")).toEqual({
      tags: ["moth shirt", "moon tee", "witchy gift"],
      left: "",
      why: null,
    });
    expect(add("  ")).toEqual({ tags: ["moth shirt"], left: "", why: null });
  });

  it.each<[text: string, why: string, tags?: string[], left?: string]>([
    ["Moth Shirt", '"Moth Shirt" is already there.'],
    ["moon, moon", '"moon" is already there.', ["moth shirt", "moon"], "moon"],
    ["a tag of 21 characters", "Etsy allows 20 characters in a tag."],
    [`ok, ${"🌙".repeat(21)}, fine`, "Etsy allows 20 characters in a tag.", ["moth shirt", "ok"]],
  ])("stay in the field from the first Etsy wouldn't take: %s", (text, why, tags, left) => {
    const added = add(text);
    expect(added.why).toBe(why);
    expect(added.tags).toEqual(tags ?? ["moth shirt"]);
    expect(added.left).toBe(left ?? text.replace("ok, ", ""));
  });

  it("are thirteen at most", () => {
    const twelve = Array.from({ length: 12 }, (_, at) => `tag ${at}`);
    const added = add("one, two", twelve);
    expect(added.tags).toHaveLength(13);
    expect(added).toMatchObject({ left: "two", why: "Etsy allows 13 tags." });
    expect(add("🌙".repeat(20), twelve).why).toBeNull();
  });
});

describe("the question about a part of the setup", () => {
  const BATCHS = { name: "Standard tee", about: "$24.99 to $30.99" };
  const [garment, , pricing] = setupWith({
    garment: { state: "open", name: "Light tee" },
    pricing: { state: "open", name: "Launch sale", about: "$19.99 to $25.99" },
  }) as [ReviewSetupLine, ReviewSetupLine, ReviewSetupLine];

  it("offers the batch's and the listing's own, each by its name", () => {
    expect(answersOf(pricing, BATCHS)).toEqual([
      { does: "batch", words: "Use Standard tee", about: "$24.99 to $30.99" },
      { does: "listing", words: "Keep Launch sale", about: "$19.99 to $25.99" },
    ]);
  });

  it("leaves a change of the garment to the full editor", () => {
    expect(answersOf(garment, { name: "Heavy tee", about: null })).toEqual([
      { does: "listing", words: "Keep Light tee", about: null },
      { does: "editor", words: "Full editor", about: null },
    ]);
  });

  it("doesn't offer the batch's price while the garment is another", () => {
    const answers = answersOf({ ...pricing, offer_batch: false }, BATCHS);
    expect(answers.map(({ does }) => does)).toEqual(["listing", "editor"]);
  });
});

describe("the first listing that waits", () => {
  const waits = reviewListing("waits");

  it.each([
    ["is approved", APPROVED],
    ["has a flagged image", FLAGGED],
    ["can't go to Etsy", BLOCKED],
  ])("isn't one that %s", (_, over) => {
    expect(firstWaiting([reviewListing("other", over), waits])).toBe(waits);
  });

  it("can be one whose flagged image has changed since", () => {
    const changed = reviewListing("changed", { flags: [flag(true)] });
    expect(firstWaiting([changed, waits])).toBe(changed);
  });

  it("can be one with a setup question, which the review asks", () => {
    const asks = reviewListing("asks", ASKS);
    expect(firstWaiting([asks, waits])).toBe(asks);
  });

  it("is none once every listing is approved or set aside", () => {
    expect(firstWaiting([reviewListing("done", APPROVED)])).toBeUndefined();
  });
});

describe("the listing Next goes to", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((name) => reviewListing(name)) as [
    ReviewListing,
    ReviewListing,
    ReviewListing,
    ReviewListing,
  ];
  const done = reviewListing("done", APPROVED);
  const aside = reviewListing("aside", FLAGGED);

  it("is the next one that waits, past those approved or set aside", () => {
    expect(nextWaiting([a, done, aside, b, c], 0)).toBe(b);
  });

  it("goes round to one passed over earlier", () => {
    expect(nextWaiting([aside, a, done, b], 3)).toBe(a);
    expect(nextWaiting([a, b, c, d], 3)).toBe(a);
  });

  it("is never the one on screen, so there is none when only that waits", () => {
    expect(nextWaiting([done, a, aside], 1)).toBeUndefined();
  });
});

describe("a listing's mark in the batch", () => {
  const markIn = (over: Partial<ReviewListing>) => markOf(reviewListing("moth", over));

  it.each([
    [APPROVED, "approved", "approved"],
    [FLAGGED, "flagged", "flagged"],
    [{ ...FLAGGED, ...ASKS }, "flagged", "flagged"],
    [ASKS, "price", "price to check"],
    [{ setup: setupWith({ garment: { state: "open" } }) }, "warning", "garment to check"],
    [{ setup: setupWith({ description: { state: "open" } }) }, "warning", "description to check"],
    [BLOCKED, "warning", "can't go to Etsy yet"],
    [{ ...ASKS, ...APPROVED }, "approved", "approved"],
  ])("%#: is %s, %s", (over, sign, says) => {
    expect(markIn(over)).toEqual({ sign, says });
  });

  it("is none for one still to be looked at", () => {
    expect(markIn({ flags: [flag(true)] })).toBeNull();
  });
});

describe("what a batch still needs of the seller", () => {
  const FERN = { setup: setupWith({ garment: { state: "open" } }) };
  const needs = (...over: Partial<ReviewListing>[]) =>
    needsOf(over.map((each, at) => reviewListing(`listing-${at}`, each)));

  it("is said in full while there is one kind", () => {
    expect(needs(ASKS, {})).toEqual({ short: "1 price to check", all: "1 price to check" });
    expect(needs(ASKS, ASKS).short).toBe("2 prices to check");
    expect(needs(BLOCKED).short).toBe("1 can't go to Etsy");
  });

  it.each([
    [[FLAGGED, ASKS], "1 flagged, 1 to check", "1 flagged, 1 price to check"],
    [[ASKS, BLOCKED], "1 to check, 1 not ready", "1 price to check, 1 can't go to Etsy"],
    [[FLAGGED, BLOCKED], "1 flagged, 1 not ready", "1 flagged, 1 can't go to Etsy"],
    [[FERN, ASKS], "2 to check", "1 garment to check, 1 price to check"],
    [[{ ...FLAGGED, ...ASKS }], "1 flagged, 1 to check", "1 flagged, 1 price to check"],
  ])("%#: is shorter for two kinds", (over, short, all) => {
    expect(needs(...over)).toEqual({ short, all });
  });

  it("is how many listings need the seller once there is more to say", () => {
    expect(
      needs({ ...FLAGGED, ...ASKS }, FLAGGED, FERN, BLOCKED, { ...ASKS, ...APPROVED }),
    ).toEqual({
      short: "4 need a look",
      all: "2 flagged, 1 garment to check, 1 price to check, 1 can't go to Etsy",
    });
    expect(needs({ ...FLAGGED, ...ASKS, ...BLOCKED }).short).toBe("1 needs a look");
  });

  it("is nothing while listings only wait to be looked at", () => {
    expect(needs({}, APPROVED)).toEqual({ short: "", all: "" });
  });
});
