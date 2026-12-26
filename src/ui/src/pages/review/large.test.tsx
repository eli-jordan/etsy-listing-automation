import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { image, lookedAt, passes, reviewListing, sharedVideo } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const IMAGES = [
  { ...image("colour", "Folded", "Ivory"), print: { x: 50, y: 60, width: 40 } },
  image("photo", "Woman at a cafe", "Ivory"),
  image("video", "Clip"),
  { ...image("colour", "Folded", "Crimson"), print: { x: 50, y: 60, width: 40 } },
  image("shared", "Size guide"),
];
const two = (over: Partial<ReviewListing> = {}) => [
  reviewListing("slow-mornings", { images: IMAGES, ...over }),
  reviewListing("rain", { images: IMAGES }),
];

const large = () => screen.queryByRole("dialog");
const inLarge = () => within(screen.getByRole("dialog"));
const left = () => screen.getByRole("group", { name: "The image" });
const wall = () => within(screen.getByRole("region", { name: "Images" }));
const row = () => within(inLarge().getByRole("group", { name: "All images" }));
const says = () => inLarge().getByRole("status").textContent;
const SPACE = " ";

describe("the large view", () => {
  it("opens on a press of the image at the left, with its name and its place", async () => {
    await openReview(two());
    fireEvent.click(within(left()).getByRole("button", { name: "Folded, Ivory, larger" }));
    expect(large()).toHaveFocus();
    expect(inLarge().getByRole("img", { name: "Folded, Ivory" })).toBeInTheDocument();
    expect(says()).toBe("Slow Mornings, 3 of 5First image, Ivory");
    press("ArrowRight");
    expect(says()).toBe("Slow Mornings, 4 of 5Crimson");
    press("ArrowLeft");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(says()).toBe("Slow Mornings, 1 of 5Woman at a cafe, Ivory");
  });

  it.each([SPACE, "Enter", "Escape"])("opens by Space and closes by '%s'", async (key) => {
    const batch = await openReview(two());
    press(SPACE);
    expect(large()).toBeInTheDocument();
    press(key);
    expect(large()).toBeNull();
    // Enter closed it, and pressed nothing under it.
    await passes(50);
    expect(batch.listings()[0]?.reviewed).toBe(false);
    expect(screen.getByText("Slow Mornings, 1 of 2")).toBeInTheDocument();
  });

  it("closes by its button", async () => {
    await openReview(two());
    press(SPACE);
    fireEvent.click(inLarge().getByRole("button", { name: "Close" }));
    expect(large()).toBeNull();
    expect(within(left()).getByText("First image, Ivory")).toBeInTheDocument();
  });

  it("gives the focus back to what opened it", async () => {
    await openReview(two());
    const opener = within(left()).getByRole("button", { name: "Folded, Ivory, larger" });
    opener.focus();
    fireEvent.click(opener);
    press("ArrowRight");
    press(SPACE);
    expect(opener).toHaveFocus();
  });

  it("leaves the image looked at last at the left", async () => {
    await openReview(two());
    press(SPACE);
    fireEvent.click(row().getByRole("button", { name: "Woman at a cafe, Ivory" }));
    expect(row().getByRole("button", { current: true })).toHaveAccessibleName(
      "Woman at a cafe, Ivory",
    );
    press("Enter");
    expect(within(left()).getByRole("img", { name: "Woman at a cafe, Ivory" })).toBeVisible();
  });

  it("has every image in one row, in the wall's order, with a sign on a flagged one", async () => {
    await openReview(two({ flags: [{ image: "folded-crimson", changed: false }] }));
    press(SPACE);
    const names = row()
      .getAllByRole("button")
      .map((each) => each.getAttribute("aria-label"));
    expect(names).toEqual([
      "Woman at a cafe, Ivory",
      "Clip, video",
      "Folded, Ivory",
      "Folded, Crimson, flagged",
      "Size guide",
    ]);
  });

  it("flags the image in it by its button or F", async () => {
    const batch = await openReview(two());
    press(SPACE);
    press("ArrowRight");
    press("f");
    const flag = inLarge().getByRole("button", { name: "Flagged" });
    expect(flag).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(batch.listings()[0]?.flags).toHaveLength(1));
    expect(batch.listings()[0]?.flags[0]?.image).toBe("folded-crimson");
    fireEvent.click(flag);
    await waitFor(() => expect(batch.listings()[0]?.flags).toEqual([]));
  });

  it("zooms the print by its button or Z, where there is a known one", async () => {
    await openReview(two());
    press(SPACE);
    const closeUp = () => large()?.querySelector("[style*=scale]") !== null;
    fireEvent.click(inLarge().getByRole("button", { name: "Zoom" }));
    expect(closeUp()).toBe(true);
    press("z");
    expect(closeUp()).toBe(false);
    press("ArrowLeft");
    expect(says()).toContain("Clip");
    expect(inLarge().queryByRole("button", { name: "Zoom" })).toBeNull();
    press("z");
    press("ArrowRight");
    expect(closeUp()).toBe(false);
  });

  it("leaves the page's own keys without effect", async () => {
    const batch = await openReview(two());
    press(SPACE);
    for (const key of ["j", "k", "?"]) press(key);
    expect(large()).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "The whole batch" })).toBeNull();
    expect(screen.getByText("Slow Mornings, 1 of 2")).toBeInTheDocument();
    expect(batch.listings()[0]?.reviewed).toBe(false);
  });

  it("lets nothing be approved by a press right after it closed", async () => {
    const batch = await openReview(two());
    press(SPACE);
    press("Enter");
    press("Enter");
    await passes(50);
    expect(batch.listings()[0]?.reviewed).toBe(false);
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });
});

describe("an image every listing has", () => {
  it("opens large from its link, without a flag, and F does nothing on it", async () => {
    const batch = await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Size guide" }));
    expect(says()).toBe("The same on all 2 listingsSize guide");
    expect(inLarge().queryByRole("button", { name: /^Flag/ })).toBeNull();
    press("f");
    await passes(50);
    expect(batch.listings()[0]?.flags).toEqual([]);
  });
});

it("plays a video in the large view, and only there", async () => {
  await openReview(two());
  fireEvent.click(wall().getByRole("button", { name: "Look at Clip" }));
  const atTheLeft = within(left()).getByLabelText("Clip");
  fireEvent.click(within(left()).getByRole("button", { name: "Clip, larger" }));
  expect(document.querySelectorAll("video")).toHaveLength(1);
  expect(inLarge().getByLabelText("Clip")).toMatchObject({ muted: true, loop: true });
  await waitFor(() => expect(atTheLeft).not.toHaveAttribute("src"));
  // Its place at the left isn't empty meanwhile, nor the wall's or the row's.
  expect(document.querySelectorAll("canvas")).toHaveLength(4);
  press("Escape");
  expect(document.querySelectorAll("video")).toHaveLength(1);
  expect(within(left()).getByLabelText("Clip")).toBeInTheDocument();
});

describe("a video every listing has", () => {
  const film = sharedVideo("Size film");
  const batch = () => [
    reviewListing("slow-mornings", { images: [...IMAGES, film] }),
    reviewListing("rain", { images: [...IMAGES, film] }),
  ];

  it("isn't asked for as a picture on the wall", async () => {
    await openReview(batch());
    const link = wall().getByRole("button", { name: "Size film" });
    expect(link.querySelector("img")).toBeNull();
    expect(wall().getByRole("button", { name: "Size guide" }).querySelector("img")).not.toBeNull();
  });

  it("plays large, without a flag", async () => {
    await openReview(batch());
    fireEvent.click(wall().getByRole("button", { name: "Size film" }));
    expect(inLarge().getByLabelText("Size film", { selector: "video" })).toBeInTheDocument();
    expect(inLarge().getByText("The same on all 2 listings")).toBeInTheDocument();
    expect(inLarge().queryByRole("button", { name: /^Flag/ })).toBeNull();
    expect(row().getByRole("button", { current: true })).toHaveAccessibleName("Size film, video");
  });
});
