import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reviewListing } from "../../test/review";
import { openReview } from "../../test/reviewPage";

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
