import { describe, expect, it } from "vitest";
import type { ReviewListing, ReviewSetupLine, SetupPart } from "../../api/batches";
import { image, reviewListing, setupWith } from "../../test/review";
import {
  addTags,
  answersOf,
  besideOf,
  buttonOf,
  cardOf,
  caseOf,
  firstWaiting as firstWaitingBut,
  headingOf,
  markOf,
  needsOf,
  nextWaiting as nextWaitingBut,
  type Pictures,
  sendOf,
  type Skipped,
  skip,
  withWords,
} from "./reviewRules";

const flag = (changed = false) => ({ image: "folded-ivory", changed });
const blocked = (part: "title" | "lead" | "other", where = "Details") => ({
  part,
  where,
  message: `Something about ${where}.`,
});

type Wrong = "title" | "lead" | "other";

const APPROVED = { reviewed: true };
const ASKS = { setup: setupWith({ pricing: { state: "open" } }) };
const FLAGGED = { flags: [flag()] };
const NO_TITLE = { title: "", blocked: [blocked("title")] };
const NO_LEAD = { lead: "", blocked: [blocked("lead")] };
const LONG_TITLE = { title: "x".repeat(141), blocked: [blocked("title")] };
const BLOCKED = { blocked: [blocked("other", "Listing Images")] };

const NOTHING: Skipped = {};
const firstWaiting = (listings: ReviewListing[]) => firstWaitingBut(listings, NOTHING);
const nextWaiting = (listings: ReviewListing[], at: number) =>
  nextWaitingBut(listings, at, NOTHING);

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
    ["has no title and a flagged image", { ...NO_TITLE, ...FLAGGED }],
    [
      "has no title and something the review can't mend",
      { title: "", blocked: [blocked("title"), blocked("other")] },
    ],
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

  it.each([
    ["no title", NO_TITLE],
    ["no lead", NO_LEAD],
    ["neither", { title: "", lead: "", blocked: [blocked("title"), blocked("lead")] }],
    ["a title over 140 characters", LONG_TITLE],
    ["no title and another price", { ...NO_TITLE, ...ASKS }],
  ])("can be one with %s, which is written here", (_, over) => {
    const lacks = reviewListing("lacks", over);
    expect(firstWaiting([lacks, waits])).toBe(lacks);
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

describe("a listing without a title that is skipped", () => {
  const good = reviewListing("good");
  const lacks = reviewListing("lacks", NO_TITLE);
  const both = { title: "", lead: "", blocked: [blocked("title"), blocked("lead")] };
  const skipped = skip(NOTHING, lacks);
  const waits = (now: Partial<ReviewListing>) =>
    firstWaitingBut([{ ...lacks, ...now }], skipped) !== undefined;

  it("doesn't come again on this visit, so a batch without titles has an end", () => {
    const other = reviewListing("other", NO_TITLE);
    expect(nextWaitingBut([lacks, good, other], 1, skipped)).toBe(other);
    expect(nextWaitingBut([lacks, other], 1, skipped)).toBeUndefined();
    expect(firstWaitingBut([lacks, other], skip(skipped, other))).toBeUndefined();
  });

  it("waits again once its title is written", () => {
    expect(waits({})).toBe(false);
    expect(waits({ title: "Written", blocked: [] })).toBe(true);
  });

  it("asks for a lead that is missing too, once its title is written", () => {
    const now = reviewListing("lacks", both);
    const without = skip(NOTHING, now);
    const titled = withWords(now, { title: "Written" });
    expect(firstWaitingBut([titled], without)).toBe(titled);
  });

  it("is set aside by a flag like any other, and stays skipped without it", () => {
    expect(waits(FLAGGED)).toBe(false);
    expect(waits({})).toBe(false);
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

describe("a listing's card on the last screen", () => {
  const CHANGED = { flags: [flag(true)] };
  const FERN = { setup: setupWith({ garment: { state: "open" } }) };
  const LONG_UNREAD = { ...LONG_TITLE, images: [], setup: [] };
  const UNREADABLE = { ...BLOCKED, images: [], setup: [], title: "" };
  const cafe = "woman-at-a-cafe-ivory";
  const REMOVED = ["folded-ivory"];
  const card = (
    over: Partial<ReviewListing>,
    unflagged: string[] = [],
    pictures: Pictures = "loaded",
  ) => cardOf(reviewListing("moth", over), pictures, unflagged);
  /** What it says and offers, in the order it stands there. */
  const read = ({ pictures, line, trouble, button }: ReturnType<typeof card>) => [
    ...pictures.flatMap(({ image, says }) => (says ? [`${image.id}: ${says}`] : [])),
    ...(line ? [`asks ${line.part}`] : []),
    ...(trouble ? [trouble.says] : []),
    ...(button ? [`[${button.words}]`] : []),
  ];

  it.each<[string, Partial<ReviewListing>, string[], string[]]>([
    ["a flag", FLAGGED, [], ["folded-ivory: Flagged"]],
    [
      "two flags",
      { flags: [{ image: cafe, changed: false }, flag()] },
      [],
      ["folded-ivory: Flagged", `${cafe}: Flagged`],
    ],
    [
      "two flags, one image changed since",
      { flags: [{ image: cafe, changed: false }, flag(true)] },
      [],
      ["folded-ivory: Image changed", `${cafe}: Flagged`],
    ],
    ["a changed image", CHANGED, [], ["folded-ivory: Image changed", "[Approve]"]],
    ["a flag taken off", {}, REMOVED, ["folded-ivory: Flag removed", "[Approve]"]],
    [
      "one flag taken off and one left",
      { flags: [{ image: cafe, changed: false }] },
      REMOVED,
      ["folded-ivory: Flag removed", `${cafe}: Flagged`],
    ],
    ["nothing", {}, [], ["folded-ivory: Nothing flagged", "[Approve]"]],
    [
      "a question",
      ASKS,
      [],
      ["folded-ivory: Nothing flagged", "asks pricing", "[Pick a price first]"],
    ],
    [
      "a question about the garment",
      FERN,
      [],
      ["folded-ivory: Nothing flagged", "asks garment", "[Pick a garment first]"],
    ],
    [
      "two questions",
      { setup: setupWith({ description: { state: "open" }, pricing: { state: "open" } }) },
      [],
      ["folded-ivory: Nothing flagged", "asks description", "[Pick a description first]"],
    ],
    ["a flag and a question", { ...FLAGGED, ...ASKS }, [], ["folded-ivory: Flagged"]],
    [
      "a changed image and a question",
      { ...CHANGED, ...ASKS },
      [],
      ["folded-ivory: Image changed", "asks pricing", "[Pick a price first]"],
    ],
    ["no title", NO_TITLE, [], ["No title yet", "[Write it]"]],
    ["no lead", NO_LEAD, [], ["No lead yet", "[Write it]"]],
    [
      "neither",
      { title: "", lead: "", blocked: [blocked("title"), blocked("lead")] },
      [],
      ["No title yet", "[Write it]"],
    ],
    ["a long title", LONG_UNREAD, [], ["The title is over 140 characters", "[Shorten it]"]],
    ["no title and a flag", { ...NO_TITLE, ...FLAGGED }, [], ["folded-ivory: Flagged"]],
    [
      "no title and a question",
      { ...NO_TITLE, ...ASKS },
      [],
      ["asks pricing", "No title yet", "[Write it]"],
    ],
    [
      "no title and a changed image",
      { ...NO_TITLE, ...CHANGED },
      [],
      ["folded-ivory: Image changed", "No title yet", "[Write it]"],
    ],
    ["another problem", BLOCKED, [], ["Can't go to Etsy yet", "[Open in full editor]"]],
    ["another problem and a flag", { ...BLOCKED, ...FLAGGED }, [], ["folded-ivory: Flagged"]],
    [
      "another problem and a flag taken off",
      BLOCKED,
      REMOVED,
      ["folded-ivory: Flag removed", "Can't go to Etsy yet", "[Open in full editor]"],
    ],
    [
      "another problem and a question",
      { ...BLOCKED, ...ASKS },
      [],
      ["asks pricing", "Can't go to Etsy yet", "[Open in full editor]"],
    ],
    [
      "a file that can't be read",
      UNREADABLE,
      [],
      ["Can't go to Etsy yet", "[Open in full editor]"],
    ],
  ])("with %s", (_, over, unflagged, says) => {
    expect(read(card(over, unflagged))).toEqual(says);
  });

  it("has a video that was flagged", () => {
    const clip = image("video", "Clip");
    expect(read(card({ flags: [{ image: clip.id, changed: false }] }))).toEqual([
      `${clip.id}: Flagged`,
    ]);
  });

  it("says what the problem is", () => {
    expect(card(BLOCKED).trouble?.why).toEqual(["Something about Listing Images."]);
  });

  it("can't approve images that haven't come", () => {
    expect(card({}, [], "loading").button).toEqual({ does: null, words: "Approve" });
    expect(card({}, [], "failed").button).toEqual({ does: null, words: "An image didn't load" });
    expect(card(NO_TITLE, [], "loading").button?.does).toBe("write");
  });
});

it("has a card for every pair of things wrong, and doing what the cards offer mends them all", () => {
  const listing = (flags: ReviewListing["flags"], parts: SetupPart[], wrong: Wrong[]) =>
    reviewListing("moth", {
      flags,
      setup: setupWith(Object.fromEntries(parts.map((part) => [part, { state: "open" }]))),
      ...(wrong.includes("title") && { title: "" }),
      ...(wrong.includes("lead") && { lead: "" }),
      blocked: wrong.map((part) => blocked(part)),
    });
  /** The listing once the seller has done the first thing its card offers. */
  function mended(now: ReviewListing): ReviewListing {
    const { pictures, line, trouble, button } = cardOf(now, "loaded", []);
    const flagged = pictures.find(({ state }) => state === "flagged");
    if (flagged)
      return { ...now, flags: now.flags.filter(({ image }) => image !== flagged.image.id) };
    if (line)
      return { ...now, setup: now.setup.map((l) => (l === line ? { ...l, state: "kept" } : l)) };
    if (trouble?.field) return withWords(now, { [trouble.field]: "Written" });
    if (button?.does === "editor") return { ...now, blocked: [] };
    return { ...now, reviewed: button?.does === "approve" };
  }
  const second = { image: "folded-crimson", changed: false };
  const flags = [[], [flag()], [flag(), second], [flag(true)], [flag(true), second]];
  const parts: SetupPart[][] = [[], ["pricing"], ["garment", "description"]];
  const wrongs: Wrong[][] = [
    [],
    ["title"],
    ["lead"],
    ["title", "lead"],
    ["other"],
    ["lead", "other"],
  ];
  const all = flags.flatMap((f) => parts.flatMap((p) => wrongs.map((w) => listing(f, p, w))));
  for (const start of all) {
    let now = start;
    for (let steps = 0; steps < 7 && !now.reviewed; steps++) now = mended(now);
    expect(now).toMatchObject({ reviewed: true, blocked: [] });
  }
});

describe("the last screen's heading", () => {
  const says = (...over: Partial<ReviewListing>[]) =>
    headingOf(over.map((each, at) => reviewListing(`listing-${at}`, each)));
  const FERN = { setup: setupWith({ garment: { state: "open" } }) };

  it.each<[string, Partial<ReviewListing>[]]>([
    ["All 2 approved", [APPROVED, APPROVED]],
    ["1 approved", [APPROVED]],
    ["1 approved, 1 listing flagged", [APPROVED, FLAGGED]],
    ["2 listings flagged", [FLAGGED, { flags: [flag(), { image: "clip", changed: false }] }]],
    ["1 price to check", [ASKS]],
    ["1 approved, 2 prices to check", [APPROVED, ASKS, ASKS]],
    ["2 to check", [ASKS, FERN]],
    ["1 can't go to Etsy", [BLOCKED]],
    ["1 approved, 1 to approve", [APPROVED, {}]],
    ["1 listing flagged", [{ ...FLAGGED, ...ASKS, ...BLOCKED }]],
    [
      "1 approved, 1 listing flagged, 1 price to check, 2 can't go to Etsy, 1 to approve",
      [APPROVED, FLAGGED, ASKS, NO_TITLE, BLOCKED, {}],
    ],
  ])("is %s", (heading, over) => {
    expect(says(...over)).toBe(heading);
  });
});

describe("Send", () => {
  const NEW = { reviewed: true, deployable: true };
  const SENT = { reviewed: true, deployable: false, on_etsy: true };
  const KEEPS = { setup: setupWith({ pricing: { name: "Launch sale", state: "kept" } }) };
  const send = (over: Record<string, Partial<ReviewListing>>) =>
    sendOf(Object.entries(over).map(([name, each]) => reviewListing(name, each)));

  it.each<[string, boolean, Partial<ReviewListing>[]]>([
    ["Send 2 drafts to Etsy", true, [NEW, NEW]],
    ["Send 1 draft to Etsy", true, [NEW, FLAGGED]],
    ["Send 1 draft to Etsy", true, [NEW, SENT]],
    ["Send 2 listings to Etsy", true, [NEW, { ...NEW, on_etsy: true }]],
    ["Send 1 listing to Etsy", true, [{ ...NEW, on_etsy: true }]],
    ["Nothing new to send", false, [SENT, SENT, {}]],
    ["Nothing to send yet", false, [{}, FLAGGED]],
  ])("reads %s", (words, can, over) => {
    expect(sendOf(over.map((each, at) => reviewListing(`listing-${at}`, each)))).toMatchObject({
      words,
      can,
    });
  });

  it("is what to press once nothing is held back", () => {
    expect(send({ a: NEW, b: SENT }).isNext).toBe(true);
    expect(send({ a: NEW, b: {} }).isNext).toBe(false);
  });

  it.each<[string[], Record<string, Partial<ReviewListing>>]>([
    [[], { moth: NEW }],
    [["Plant Person stays here until it's fixed."], { moth: NEW, "plant-person": FLAGGED }],
    [["Rain stays here until approved."], { moth: NEW, rain: {} }],
    [["Rain stays here until it's fixed."], { moth: NEW, rain: NO_TITLE }],
    [["Rain and Lake stay here until they're fixed."], { moth: NEW, rain: FLAGGED, lake: BLOCKED }],
    [["Rain and Lake stay here until they're ready."], { moth: NEW, rain: FLAGGED, lake: ASKS }],
    [["3 listings stay here until approved."], { moth: NEW, a: {}, b: {}, c: ASKS }],
    [["Moth keeps Launch sale."], { moth: { ...NEW, ...KEEPS } }],
    [
      ["Moth keeps its own setup."],
      {
        moth: {
          ...NEW,
          setup: setupWith({ garment: { state: "kept" }, pricing: { state: "kept" } }),
        },
      },
    ],
    [
      ["Moth and Rain keep their own setup."],
      { moth: { ...NEW, ...KEEPS }, rain: { ...NEW, ...KEEPS }, lake: { ...SENT, ...KEEPS } },
    ],
    [
      ["Rain stays here until it's fixed.", "Moth keeps Launch sale."],
      { moth: { ...NEW, ...KEEPS }, rain: { ...FLAGGED, ...KEEPS } },
    ],
    [[], { moth: SENT, rain: {} }],
  ])("says %j", (says, over) => {
    expect(send(over).says).toEqual(says);
  });
});
