import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { refusal } from "../../test/api";
import { lookedAt, passes, reviewListing } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const FLAGS = "/api/batches/{batch_id}/rows/{row}/flags";
const IVORY = { image: "folded-ivory", changed: false };

const main = (name: string) => screen.getByRole("button", { name });
const large = () => within(screen.getByRole("group", { name: "The image" }));
const wall = () => within(screen.getByRole("region", { name: "Images" }));
/** The one on the image at the left. */
const flagButton = () => large().getByRole("button", { name: /^Flag/ });

const two = (over: Partial<ReviewListing> = {}) => [
  reviewListing("moth", over),
  reviewListing("rain"),
];
type Batch = Awaited<ReturnType<typeof openReview>>;
const flagsOf = ({ listings }: Batch) => listings()[0]?.flags.map(({ image }) => image);

describe("the image at the left", () => {
  it("is flagged by its button or by F, and the flag taken off the same way", async () => {
    const batch = await openReview(two());
    expect(flagButton()).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(flagButton());
    expect(flagButton()).toHaveAttribute("aria-pressed", "true");
    expect(flagButton()).toHaveAccessibleName("Flagged");
    expect(main("Next")).toBeInTheDocument();
    await waitFor(() => expect(flagsOf(batch)).toEqual(["folded-ivory"]));
    press("f");
    expect(flagButton()).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(flagsOf(batch)).toEqual([]));
  });

  it("is the one F flags, not the listing's first", async () => {
    const batch = await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Look at Folded, Crimson" }));
    press("F");
    await waitFor(() => expect(flagsOf(batch)).toEqual(["folded-crimson"]));
  });

  it("has no flag to press when every listing of the batch has it", async () => {
    const batch = await openReview(two());
    fireEvent.click(main("Size guide"));
    expect(large().queryByRole("button", { name: /^Flag/ })).toBeNull();
    press("f");
    await passes(50);
    expect(batch.server.sent("PUT", "/api/batches/spring/rows/row-moth/flags")).toEqual([]);
  });

  it("stays flagged through a double click and a key held down", async () => {
    const batch = await openReview(two());
    fireEvent.click(flagButton(), { detail: 1 });
    fireEvent.click(flagButton(), { detail: 2 });
    expect(flagButton()).toHaveAttribute("aria-pressed", "true");
    press("f", { repeat: true });
    expect(flagButton()).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(flagsOf(batch)).toEqual(["folded-ivory"]));
  });

  it("is flagged again once it has changed since", async () => {
    const batch = await openReview(two({ flags: [{ ...IVORY, changed: true }] }));
    expect(flagButton()).toHaveAttribute("aria-pressed", "false");
    press("f");
    expect(main("Next")).toBeInTheDocument();
    await waitFor(() => expect(batch.listings()[0]?.flags).toEqual([IVORY]));
  });
});

it("flags an image on the wall without opening it", async () => {
  const batch = await openReview(two());
  const flag = wall().getByRole("button", { name: "Flag Folded, Crimson" });
  fireEvent.click(flag);
  expect(flag).toHaveAttribute("aria-pressed", "true");
  expect(large().getByText("First image, Ivory")).toBeInTheDocument();
  await waitFor(() => expect(flagsOf(batch)).toEqual(["folded-crimson"]));
  // The image at the left has its flag there.
  expect(wall().queryByRole("button", { name: "Flag Folded, Ivory" })).toBeNull();
});

describe("the main button after a flag", () => {
  it("goes on for an Enter right after F, and approves nothing", async () => {
    const batch = await openReview(two());
    press("f");
    press("Enter");
    expect(screen.getByRole("heading", { name: "The title of rain" })).toBeInTheDocument();
    await waitFor(() => expect(flagsOf(batch)).toEqual(["folded-ivory"]));
    expect(batch.listings().some(({ reviewed }) => reviewed)).toBe(false);
  });

  it("doesn't approve for an Enter right after the flag came off", async () => {
    const batch = await openReview(two({ flags: [IVORY] }));
    press("f");
    press("Enter");
    await passes(100);
    expect(batch.listings().some(({ reviewed }) => reviewed)).toBe(false);
    expect(main("Approve and next")).toBeInTheDocument();
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });
});

it("takes the approval away from a listing that is flagged", async () => {
  const batch = await openReview(two({ reviewed: true }));
  expect(screen.getByRole("banner")).toHaveTextContent("1 of 2 approved");
  press("f");
  expect(screen.getByRole("banner")).toHaveTextContent("0 of 2 approved");
  expect(screen.getByText("Held back until it's fixed")).toBeInTheDocument();
  await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(false));
});

it("shows a listing approved elsewhere without its flag", async () => {
  const batch = await openReview(two({ flags: [IVORY] }));
  expect(flagButton()).toHaveAttribute("aria-pressed", "true");
  batch.change("row-moth", (listing) => ({ ...listing, reviewed: true, flags: [] }));
  fireEvent.focus(window);
  await screen.findByText("Approved");
  expect(flagButton()).toHaveAttribute("aria-pressed", "false");
});

it("puts back a flag the server refuses, and says why", async () => {
  const batch = await openReview(two());
  const waiting: ((answer: Response) => void)[] = [];
  batch.server.on("PUT", FLAGS, () => new Promise<Response>((answer) => waiting.push(answer)));
  press("f");
  expect(flagButton()).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(waiting).toHaveLength(1));
  await act(async () => waiting[0]?.(refusal(404, "That image isn't in the gallery any more")));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Not flagged. That image isn't in the gallery any more.",
  );
  expect(flagButton()).toHaveAttribute("aria-pressed", "false");
  expect(main("Approve and next")).toBeInTheDocument();
});
