import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AT_ONCE, image, passes, picturesCome, reviewListing } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const left = () => screen.getByRole("group", { name: "The image" });
const wall = () => within(screen.getByRole("region", { name: "Images" }));
const two = () => [reviewListing("moth"), reviewListing("rain")];

/** The pictures drawn on top of each other in `place`, by their size, the uppermost last. */
const sizesIn = (place: HTMLElement) =>
  [...place.querySelectorAll("img")]
    .sort((a, b) => Number(b.matches(".-z-1")) - Number(a.matches(".-z-1")))
    .map((img) => new URL(img.src, "https://app").searchParams.get("scale") ?? "full");

describe("an image pressed on the wall", () => {
  it("shows as it is on the wall until its large picture is there", async () => {
    await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Look at Folded, Crimson" }));
    expect(sizesIn(left())).toEqual(["tile", "editor"]);
    const large = within(left()).getByRole("img", { name: "Folded, Crimson" });
    fireEvent.load(large);
    expect(sizesIn(left())).toEqual(["editor"]);
  });

  it("shows nothing under what says its large picture didn't load", async () => {
    await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Look at Folded, Crimson" }));
    fireEvent.error(within(left()).getByRole("img", { name: "Folded, Crimson" }));
    expect(within(left()).getByText("Didn't load")).toBeInTheDocument();
    expect(sizesIn(left())).toEqual(["editor"]);
  });
});

const MIDDLE = { x: 50, y: 40, width: 26 };
const PRINTED = [
  { ...image("colour", "Folded", "Ivory"), print: MIDDLE },
  { ...image("photo", "Woman at a cafe", "Ivory"), print: MIDDLE },
  image("video", "Clip"),
  { ...image("colour", "Folded", "Crimson"), print: MIDDLE },
  image("photo", "A photo of my own"),
  image("shared", "Size guide"),
];
const printed = (...names: string[]) =>
  names.map((name) => reviewListing(name, { images: PRINTED }));

/** The images shown close up, by name, with the one at the left first. */
const closeUp = () =>
  [left(), ...wall().getAllByRole("button", { name: /^Look at/ })]
    .filter((place) => place.querySelector("[style*=scale]"))
    .map((place) => place.getAttribute("aria-label"));
const EVERY_PRINT = [
  "The image",
  "Look at Woman at a cafe, Ivory",
  "Look at Folded, Ivory",
  "Look at Folded, Crimson",
];

describe("zooming all prints", () => {
  it("brings every known print close, by its button or Z, and shows whole shirts again", async () => {
    await openReview(printed("moth", "rain"));
    expect(closeUp()).toEqual([]);
    fireEvent.click(wall().getByRole("button", { name: "Zoom all prints" }));
    expect(closeUp()).toEqual(EVERY_PRINT);
    fireEvent.click(wall().getByRole("button", { name: "Show whole shirts" }));
    expect(closeUp()).toEqual([]);
    press("z");
    expect(closeUp()).toEqual(EVERY_PRINT);
    press("z");
    expect(closeUp()).toEqual([]);
  });

  it("goes on while the seller looks from image to image", async () => {
    await openReview(printed("moth", "rain"));
    press("z");
    press("ArrowRight");
    expect(within(left()).getByRole("img", { name: "Folded, Crimson" })).toBeInTheDocument();
    expect(closeUp()).toEqual(EVERY_PRINT);
  });

  it("turns itself off when another listing opens, and stays off on the way back", async () => {
    await openReview(printed("moth", "rain"));
    press("z");
    press("j");
    expect(closeUp()).toEqual([]);
    press("k");
    expect(closeUp()).toEqual([]);
  });

  it("isn't offered on a listing without a known print, where Z does nothing", async () => {
    await openReview([reviewListing("moth"), ...printed("rain")]);
    expect(wall().queryByRole("button", { name: "Zoom all prints" })).toBeNull();
    press("z");
    press("j");
    expect(closeUp()).toEqual([]);
  });
});

describe("a picture drawn larger than its pixels", () => {
  let come: (() => void)[];
  beforeEach(() => {
    vi.stubGlobal("devicePixelRatio", 3);
    come = [];
    vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(function (
      this: HTMLImageElement,
    ) {
      const isWhole = /scene-preview\?(?!.*scale=)/.test(this.src);
      return isWhole ? new Promise((done) => come.push(done)) : AT_ONCE;
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("changes to its next size once that has come, and the button doesn't wait for it", async () => {
    await openReview(printed("moth", "rain"));
    expect(sizesIn(left())).toEqual(["editor"]);
    press("z");
    expect(sizesIn(left())).toEqual(["editor"]);
    expect(screen.getByRole("button", { name: "Approve and next" })).not.toHaveAttribute(
      "aria-disabled",
    );
    await passes(160);
    await act(async () => come.forEach((done) => done()));
    expect(sizesIn(left())).toEqual(["editor", "full"]);
    expect(screen.getByRole("button", { name: "Approve and next" })).not.toHaveAttribute(
      "aria-disabled",
    );
    press("z");
    expect(sizesIn(left())).toEqual(["editor"]);
  });

  it("changes in the large view without a zoom, but not on an image passed by", async () => {
    await openReview(printed("moth", "rain"));
    press(" ");
    press("ArrowRight");
    await passes(50);
    press("ArrowLeft");
    await passes(160);
    expect(come).toHaveLength(1);
    await act(async () => come.forEach((done) => done()));
    const picture = screen.getByRole("dialog").querySelector("[style*='--shape']");
    expect(sizesIn(picture as HTMLElement)).toEqual(["tile", "editor", "full"]);
  });

  it("changes on the wall once the listings beside this one are ready", async () => {
    await openReview(printed("moth", "rain"));
    const tile = wall().getByRole("button", { name: "Look at Folded, Crimson" });
    press("z");
    await waitFor(() => expect(sizesIn(tile)).toEqual(["tile", "editor"]));
    press("j");
    picturesCome();
    expect(sizesIn(wall().getByRole("button", { name: "Look at Folded, Crimson" }))).toEqual([
      "tile",
    ]);
  });
});

describe("a video at the left", () => {
  const clip = () => within(left()).getByLabelText<HTMLVideoElement>("Clip");
  const look = () => fireEvent.click(wall().getByRole("button", { name: "Look at Clip" }));

  it("plays muted and over again, with the browser's controls, over its still", async () => {
    await openReview(two());
    look();
    expect(clip()).toMatchObject({ muted: true, loop: true, autoplay: true, controls: true });
    expect(left().querySelector("canvas")).not.toBeNull();
    const tile = wall().getByRole("button", { name: "Look at Clip" });
    expect(tile.querySelector("canvas")).not.toBeNull();
  });

  it("waits to be played for someone who asks for reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduced-motion"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await openReview(two());
    look();
    expect(clip().autoplay).toBe(false);
    vi.unstubAllGlobals();
  });

  it.each([
    ["another image", () => press("ArrowRight")],
    ["another listing", () => press("j")],
  ])("gives its connection back for %s", async (_, go) => {
    await openReview(two());
    look();
    const playing = clip();
    go();
    expect(document.querySelector("video")).toBeNull();
    await waitFor(() => expect(playing).not.toHaveAttribute("src"));
  });

  it("keeps the keys pressed on its controls", async () => {
    await openReview(two());
    look();
    fireEvent.keyDown(clip(), { key: "ArrowRight" });
    fireEvent.keyDown(clip(), { key: "j" });
    expect(clip()).toBeInTheDocument();
  });

  it("gives the keys back after a click on it", async () => {
    await openReview(two());
    look();
    clip().tabIndex = 0;
    clip().focus();
    fireEvent.pointerUp(clip());
    expect(clip()).not.toHaveFocus();
  });
});
