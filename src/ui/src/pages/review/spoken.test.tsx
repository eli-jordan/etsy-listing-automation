import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openOnPhone } from "../../test/phoneReview";
import { reviewListing } from "../../test/review";
import { allSaved, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(async () => {
  await allSaved();
  vi.useRealTimers();
});

const two = () => [reviewListing("moth"), reviewListing("rain")];
/** What the parts of the page that are read out as they change say now. */
const said = () =>
  screen
    .getAllByRole("status")
    .map((region) => region.textContent)
    .filter(Boolean);

it("says which image is at the left once it isn't the one the listing opened with", async () => {
  await openReview(two());
  expect(said()).toEqual(["Moth, 1 of 2"]);
  press("ArrowRight");
  expect(said()).toEqual(["Folded, Crimson. Moth, 1 of 2"]);
  press("Escape");
  expect(said()).toEqual(["Moth, 1 of 2"]);
  press("j");
  expect(said()).toEqual(["Rain, 2 of 2"]);
});

it("leaves that to the image open large while there is one", async () => {
  await openReview(two());
  press(" ");
  press("ArrowRight");
  expect(said()).toEqual(["Moth, 1 of 2", "Moth, 4 of 5Crimson"]);
});

it("says that words were saved, which only a sign shows", async () => {
  await openReview(two());
  const title = screen.getByRole("textbox", { name: "Title" });
  act(() => title.focus());
  fireEvent.change(title, { target: { value: "Better" } });
  fireEvent.keyDown(title, { key: "Enter" });
  await waitFor(() => expect(said()).toEqual(["Moth, 1 of 2", "Title saved"]));
});

it("has the lead once, as the field it is written in", async () => {
  await openReview(two());
  expect(screen.getByRole("textbox", { name: "Lead" })).toHaveValue("The lead of moth");
  const read = screen.queryAllByRole("paragraph").map(({ textContent }) => textContent);
  expect(read).not.toContain("The lead of moth");
});

const flags = [{ image: "woman-at-a-cafe-ivory", changed: false }];
const CAFE = /^Look at Woman at a cafe, Ivory/;
const tile = () => screen.getByRole("button", { name: CAFE });

it("says that an image on the wall is flagged where no button beside it does", async () => {
  await openReview([reviewListing("moth", { flags }), reviewListing("rain")]);
  expect(tile()).toHaveAccessibleName("Look at Woman at a cafe, Ivory");
  expect(screen.getByRole("button", { name: "Flag Woman at a cafe, Ivory" })).toBePressed();
  fireEvent.click(tile());
  expect(tile()).toHaveAccessibleName("Look at Woman at a cafe, Ivory, flagged");
});

it("says so on a phone, whose wall has no such buttons", async () => {
  await openOnPhone([reviewListing("moth", { flags }), reviewListing("rain")]);
  expect(tile()).toHaveAccessibleName("Look at Woman at a cafe, Ivory, flagged");
});
