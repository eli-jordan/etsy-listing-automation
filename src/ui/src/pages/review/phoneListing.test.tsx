import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  goesBy,
  main,
  openOnPhone,
  pressMain,
  scrolledTo,
  scrolls,
  shows,
  slipsOut,
} from "../../test/phoneReview";
import { allSaved } from "../../test/reviewPage";
import { image, passes, picturesCome, reviewListing, setupWith } from "../../test/review";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(async () => {
  await allSaved();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const [CAFE, CLIP, IVORY, CRIMSON] = [
  "Woman at a cafe, Ivory",
  "Clip",
  "Folded, Ivory",
  "Folded, Crimson",
] as const;
const OTHERS = [CAFE, CLIP, CRIMSON];

const foot = () => screen.getByRole("contentinfo");
const undo = () => within(foot()).queryByRole("button", { name: /Undo$/ });
const two = () => [reviewListing("moth"), reviewListing("rain")];
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const load = (name: string) => {
  const tile = screen.getByRole("button", { name: `Look at ${name}` });
  tile.querySelectorAll("img").forEach((picture) => fireEvent.load(picture));
};
const fail = (name: string) => {
  // Without its layers first, and then not at all.
  for (let tries = 0; tries < 2; tries += 1) {
    const tile = screen.getByRole("button", { name: `Look at ${name}` });
    tile.querySelectorAll("img").forEach((picture) => fireEvent.error(picture));
  }
};

describe("a listing on a phone", () => {
  it("reads from its first image to its last, under its own name", async () => {
    await openOnPhone(two());
    expect(heading()).toBe("Moth");
    const inOrder = [
      screen.getByRole("group", { name: "The image" }),
      screen.getByRole("heading", { name: "The title of moth" }),
      screen.getByLabelText("Lead"),
      screen.getByRole("list", { name: "Made with" }),
      screen.getByRole("button", { name: "1 tag" }),
      screen.getByRole("button", { name: "Size and info" }),
      screen.getByRole("link", { name: "Full editor" }),
      screen.getByRole("region", { name: "Images" }),
    ];
    for (const [at, part] of inOrder.slice(1).entries())
      expect(inOrder[at]?.compareDocumentPosition(part)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText("Moth, 1 of 2")).toHaveAttribute("role", "status");
  });

  it("has the phone's layout in a window too narrow for a laptop's as well", async () => {
    await openOnPhone(two(), { phone: false });
    expect(heading()).toBe("Moth");
  });

  it("is approved only once every image has been on the screen", async () => {
    const batch = await openOnPhone(two());
    expect(main()).toHaveTextContent("See all images");
    goesBy(CAFE);
    expect(main()).toHaveTextContent("2 more images");
    goesBy(CLIP);
    expect(main()).toHaveTextContent("1 more image");
    await pressMain();
    expect(batch.listings()[0]?.reviewed).toBe(false);
    goesBy(CRIMSON);
    expect(main()).toHaveTextContent("Approve and next");
    await pressMain();
    expect(heading()).toBe("Rain");
    expect(main()).toHaveTextContent("See all images");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });

  it("doesn't ask for the images every listing has", async () => {
    await openOnPhone([
      reviewListing("moth", { images: [image("photo", "Cafe"), image("shared", "Size guide")] }),
    ]);
    expect(main()).toHaveTextContent("Approve and finish");
  });

  it("goes straight to Approve with one image", async () => {
    await openOnPhone([reviewListing("moth", { images: [image("photo", "Cafe")] }), ...two()]);
    expect(main()).toHaveTextContent("Approve and next");
    expect(screen.queryByRole("region", { name: "Images" })).toBeNull();
  });

  it("takes no press on Approve before it has stood there for a moment", async () => {
    const batch = await openOnPhone(two());
    goesBy(...OTHERS);
    fireEvent.click(main());
    await passes(100);
    expect(heading()).toBe("Moth");
    await pressMain();
    expect(heading()).toBe("Rain");
    fireEvent.click(main());
    fireEvent.click(main());
    expect(scrolledTo()).toBe(0);
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });

  it("doesn't ask an approved listing for anything", async () => {
    await openOnPhone([reviewListing("moth", { reviewed: true }), reviewListing("rain")]);
    expect(main()).toHaveTextContent("Next");
  });
});

describe("an image counts as seen", () => {
  it("with three quarters of it on the screen, and no less", async () => {
    await openOnPhone(two());
    shows(CAFE, 74);
    expect(main()).toHaveTextContent("See all images");
    shows(CAFE, 75);
    expect(main()).toHaveTextContent("2 more images");
  });

  it("when it is higher than the window and fills three quarters of that", async () => {
    await openOnPhone(two());
    shows(CAFE, 440, 1000);
    expect(main()).toHaveTextContent("See all images");
    shows(CAFE, 460, 1000);
    expect(main()).toHaveTextContent("2 more images");
  });

  it("only when it has loaded: one that goes by before that has to come back", async () => {
    await openOnPhone(two(), { pictures: false });
    goesBy(CAFE, CRIMSON);
    picturesCome();
    expect(main()).toHaveTextContent("See all images");
    goesBy(CAFE);
    expect(main()).toHaveTextContent("2 more images");
  });

  it("when it loads while it is on the screen", async () => {
    await openOnPhone(two(), { pictures: false });
    shows(CAFE, 100);
    expect(main()).toHaveTextContent("See all images");
    load(CAFE);
    expect(main()).toHaveTextContent("3 more images");
  });

  it("not when it loads just as it leaves the screen", async () => {
    await openOnPhone(two(), { pictures: false });
    shows(CAFE, 100);
    slipsOut(CAFE);
    load(CAFE);
    expect(main()).toHaveTextContent("See all images");
    expect(screen.queryByText("3 more images")).toBeNull();
    goesBy(CAFE);
    picturesCome();
    expect(main()).toHaveTextContent("2 more images");
  });

  it("never when it failed: the button goes past it, and there is nothing to approve", async () => {
    const batch = await openOnPhone(two(), { pictures: false });
    fail(CAFE);
    picturesCome();
    goesBy(CLIP, CRIMSON);
    expect(main()).toHaveTextContent("1 more image");
    goesBy(CAFE);
    expect(main()).toHaveTextContent("Next");
    expect(foot()).toHaveTextContent("An image didn't load");
    fireEvent.click(screen.getByRole("button", { name: `Retry ${CAFE}` }));
    load(CAFE);
    expect(main()).toHaveTextContent("1 more image");
    goesBy(CAFE);
    expect(main()).toHaveTextContent("Approve and next");
    expect(batch.listings()[0]?.reviewed).toBe(false);
  });

  it("for as long as the review is open", async () => {
    await openOnPhone(two());
    goesBy(...OTHERS);
    await pressMain();
    fireEvent.click(screen.getByRole("button", { name: "Moth approved. Undo" }));
    expect(heading()).toBe("Moth");
    expect(main()).toHaveTextContent("Approve and next");
  });

  it("not by the images that were in the same places on the listing before", async () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1000);
    await openOnPhone(two());
    scrolls(400);
    for (const name of OTHERS) shows(name, 100);
    await pressMain();
    expect(heading()).toBe("Rain");
    expect(main()).toHaveTextContent("See all images");
    expect(undo()).not.toBeNull();
  });

  it("until it is another picture", async () => {
    const batch = await openOnPhone(two());
    goesBy(...OTHERS);
    expect(main()).toHaveTextContent("Approve and next");
    batch.change("row-moth", (listing) => ({
      ...listing,
      picture_versions: {
        ...listing.picture_versions,
        "woman-at-a-cafe-ivory": { scene: "drawn-anew", layered: null },
      },
    }));
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => {
      picturesCome();
      expect(main()).toHaveTextContent("1 more image");
    });
  });
});

describe("the button on the way through the images", () => {
  /** Where things are on the page, from its top, in a window 600 high. */
  function laidOut(tops: Record<string, number>, { words = 500, height = 100 } = {}) {
    const box = (top: number, tall: number) =>
      ({ top, bottom: top + tall, height: tall, left: 0, right: 100, width: 100 }) as DOMRect;
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const from = document.querySelector("[data-page]")?.scrollTop ?? 0;
      if (this.matches("[data-page]")) return box(0, 600);
      if (this.matches("[data-words]")) return box(400 - from, words - 400);
      const name = this.querySelector("button")?.getAttribute("aria-label") ?? "";
      const top = this.matches("section") ? 600 : tops[name.replace("Look at ", "")];
      return box((top ?? 0) - from, height);
    });
  }
  afterEach(() => void vi.restoreAllMocks());

  const TOPS = { [CAFE]: 604, [CLIP]: 1190, [IVORY]: 1500, [CRIMSON]: 1700 };

  it("goes to the start of them, and then on by less than a screen", async () => {
    laidOut(TOPS);
    await openOnPhone(two());
    await pressMain();
    expect(scrolledTo()).toBe(600);
    shows(CAFE, 100);
    await pressMain();
    expect(scrolledTo()).toBe(1140);
  });

  it("never goes past one that hasn't been seen, and goes back up for the last", async () => {
    laidOut({ ...TOPS, [CLIP]: 1130 });
    await openOnPhone(two());
    await pressMain();
    await pressMain();
    expect(scrolledTo()).toBeLessThan(1130);
    goesBy(CLIP, CRIMSON);
    scrolls(1700);
    expect(main()).toHaveTextContent("1 more image");
    await pressMain();
    expect(scrolledTo()).toBeLessThan(604);
  });

  it("brings the rest of the words first when they don't fit", async () => {
    laidOut(TOPS, { words: 780 });
    await openOnPhone(two());
    expect(main()).toHaveTextContent("Read the rest");
    await pressMain();
    expect(scrolledTo()).toBe(180);
    scrolls(180);
    expect(main()).toHaveTextContent("See all images");
    scrolls(0);
    expect(main()).toHaveTextContent("See all images");
  });

  it("brings them before Approve too when there is only one image", async () => {
    laidOut({}, { words: 780 });
    const batch = await openOnPhone([
      reviewListing("moth", { images: [image("photo", "Cafe")] }),
      reviewListing("rain"),
    ]);
    expect(main()).toHaveTextContent("Read the rest");
    await pressMain();
    expect(batch.listings()[0]?.reviewed).toBe(false);
    scrolls(180);
    expect(main()).toHaveTextContent("Approve and next");
  });

  it("asks for the words once, and again when they are others", async () => {
    laidOut({}, { words: 780 });
    const batch = await openOnPhone([
      reviewListing("moth", { images: [image("photo", "Cafe")] }),
      reviewListing("rain"),
    ]);
    scrolls(180);
    await pressMain();
    expect(heading()).toBe("Rain");
    fireEvent.click(screen.getByRole("button", { name: "Moth approved. Undo" }));
    expect(scrolledTo()).toBe(0);
    expect(main()).toHaveTextContent("Approve and next");

    batch.change("row-moth", (listing) => ({ ...listing, title: "Written in the editor" }));
    fireEvent.click(screen.getByRole("button", { name: /of 2 approved/ }));
    fireEvent.click(screen.getByRole("button", { name: "Rain" }));
    await waitFor(() => expect(heading()).toBe("Rain"));
    act(() => void window.dispatchEvent(new Event("focus")));
    await passes(20);
    fireEvent.click(screen.getByRole("button", { name: /of 2 approved/ }));
    fireEvent.click(screen.getByRole("button", { name: "Moth" }));
    await waitFor(() => expect(heading()).toBe("Moth"));
    expect(main()).toHaveTextContent("Read the rest");
  });
});

describe("what holds a listing back, on a phone", () => {
  it("doesn't keep the images of a flagged one from being looked at", async () => {
    await openOnPhone(two());
    fireEvent.click(screen.getByRole("button", { name: "Flag" }));
    expect(foot()).toHaveTextContent("Held back until it's fixed");
    expect(main()).toHaveTextContent("See all images");
    goesBy(...OTHERS);
    expect(main()).toHaveTextContent("Next");
    expect(foot()).toHaveTextContent("Held back until it's fixed");
  });

  it("asks about another price after the images", async () => {
    const setup = setupWith({ pricing: { name: "Launch sale", state: "open" } });
    const batch = await openOnPhone([reviewListing("moth", { setup }), reviewListing("rain")]);
    const price = screen.getByRole("button", { name: /^Launch sale/ });
    fireEvent.click(price);
    await passes(10);
    expect(document.querySelector("[data-pointed-at]")).toBeNull();
    goesBy(...OTHERS);
    const asked = screen.getByRole("group", { name: "Which price?" });
    fireEvent.click(price);
    expect(document.querySelector("[data-pointed-at]")).not.toBeNull();
    await passes(460);
    fireEvent.click(within(asked).getByRole("button", { name: /^Keep Launch sale/ }));
    expect(main()).toHaveTextContent("Approve and next");
    expect(screen.getByRole("button", { name: "Launch sale kept. Undo" })).toHaveTextContent(
      "Launch sale",
    );
    await waitFor(() => expect(batch.listings()[0]?.setup[2]?.state).toBe("kept"));
  });

  it("puts the cursor in a title that has to be written, without the images first", async () => {
    await openOnPhone([
      reviewListing("moth", {
        title: "",
        blocked: [{ part: "title", where: "Details", message: "A title is required" }],
      }),
      reviewListing("rain"),
    ]);
    expect(main()).toHaveTextContent("Write a title first");
    fireEvent.click(main());
    expect(screen.getByLabelText("Title")).toHaveFocus();
    fireEvent.blur(screen.getByLabelText("Title"));
    await passes(460);
    fireEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    expect(heading()).toBe("Rain");
  });
});

describe("Undo on a phone", () => {
  async function approveOne() {
    const batch = await openOnPhone(two());
    goesBy(...OTHERS);
    await pressMain();
    return batch;
  }

  it("names what it takes back, and stays until the images are asked for", async () => {
    await approveOne();
    expect(undo()).toHaveTextContent("UndoMoth");
    await passes(20_000);
    expect(undo()).toBeInTheDocument();
    await pressMain();
    expect(undo()).toBeNull();
  });

  it("goes when the page is scrolled by hand", async () => {
    await approveOne();
    scrolls(24);
    expect(undo()).toBeInTheDocument();
    scrolls(25);
    expect(undo()).toBeNull();
  });

  it("goes back to the listing it takes the approval from", async () => {
    const batch = await approveOne();
    fireEvent.click(undo() as HTMLElement);
    expect(heading()).toBe("Moth");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(false));
  });
});
