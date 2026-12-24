import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookedAt, passes, reviewListing, setupWith } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const FLAGGED = { flags: [{ image: "folded-ivory", changed: false }] };
const batchOf = () => [
  reviewListing("moth"),
  reviewListing("rain", { reviewed: true }),
  reviewListing("lake", FLAGGED),
  reviewListing("hike", { setup: setupWith({ pricing: { state: "open" } }) }),
  reviewListing("fern", { setup: setupWith({ garment: { state: "open" } }) }),
  reviewListing("sage", {
    blocked: [{ part: "other", where: "Details", message: "Add a tag." }],
  }),
];
const NAMES = [
  "Moth",
  "Rain, approved",
  "Lake, flagged",
  "Hike, price to check",
  "Fern, garment to check",
  "Sage, can't go to Etsy yet",
];

const strip = () => within(screen.getByRole("navigation", { name: "Listings in this batch" }));
const count = () => screen.getByRole("button", { name: /approved/, expanded: false });
const panel = () => screen.queryByRole("dialog", { name: "The whole batch" });
const inPanel = () => within(screen.getByRole("dialog", { name: "The whole batch" }));
const namesIn = (place: Pick<typeof screen, "getAllByRole">) =>
  place.getAllByRole("button").map((button) => button.getAttribute("aria-label"));
const title = (name: string) => screen.queryByRole("heading", { name: `The title of ${name}` });

describe("the header", () => {
  it("says on each listing of the strip what was decided or what it needs", async () => {
    await openReview(batchOf());
    expect(namesIn(strip())).toEqual(NAMES);
    expect(strip().getByTitle("Lake, flagged")).toBeInTheDocument();
  });

  it("counts what is approved and, under it, what waits for the seller", async () => {
    const batch = await openReview(batchOf());
    expect(count()).toHaveTextContent("1 of 6 approved");
    expect(count()).toHaveTextContent("4 need a look");
    const all = "1 flagged, 1 garment to check, 1 price to check, 1 can't go to Etsy";
    expect(within(count()).getByTitle(all)).toBeInTheDocument();
    press("f");
    expect(count()).toHaveTextContent("5 need a look");
    expect(strip().getByRole("button", { name: "Moth, flagged" })).toBeInTheDocument();
    await waitFor(() => expect(batch.listings()[0]?.flags).toHaveLength(1));
  });
});

describe("the whole batch", () => {
  it("opens on a press of the count, with each listing by its name", async () => {
    await openReview(batchOf());
    fireEvent.click(count());
    expect(namesIn(inPanel())).toEqual(NAMES);
    expect(inPanel().getByRole("button", { current: true })).toHaveAccessibleName("Moth");
    expect(inPanel().getByText("Lake")).toBeInTheDocument();
    expect(inPanel().getByText("next listing")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /approved/, expanded: true }));
    expect(panel()).toBeNull();
  });

  it("opens and closes on ?, and closes on Esc and on a press beside it", async () => {
    await openReview(batchOf());
    press("?");
    expect(panel()).toHaveFocus();
    press("?");
    expect(panel()).toBeNull();
    press("?");
    press("Escape");
    expect(panel()).toBeNull();
    press("?");
    fireEvent.click(document.querySelector("[data-scrim]") as HTMLElement);
    expect(panel()).toBeNull();
  });

  it("goes to the listing chosen, and closes", async () => {
    await openReview(batchOf());
    press("?");
    fireEvent.click(inPanel().getByRole("button", { name: "Rain, approved" }));
    expect(panel()).toBeNull();
    expect(title("rain")).toBeInTheDocument();
  });

  it("gives the focus back to what opened it", async () => {
    await openReview(batchOf());
    const opener = count();
    opener.focus();
    fireEvent.click(opener);
    expect(panel()).toHaveFocus();
    press("Escape");
    expect(opener).toHaveFocus();
  });

  it("takes the page's keys away while it is open", async () => {
    const batch = await openReview(batchOf());
    press("?");
    await lookedAt();
    for (const key of ["Enter", "f", "j", "k", "ArrowRight"]) press(key);
    await passes(50);
    expect(title("moth")).toBeInTheDocument();
    expect(screen.getByText("First image, Ivory")).toBeInTheDocument();
    expect(batch.listings()[0]).toMatchObject({ reviewed: false, flags: [] });
  });

  it("lets nothing be approved by a press right after it closed", async () => {
    const batch = await openReview(batchOf());
    press("?");
    await lookedAt();
    press("Escape");
    press("Enter");
    await passes(50);
    expect(title("moth")).toBeInTheDocument();
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });
});
