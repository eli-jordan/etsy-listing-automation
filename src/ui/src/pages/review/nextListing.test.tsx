import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { report } from "../../telemetry/report";
import { openOnPhone, pressMain } from "../../test/phoneReview";
import { image, lookedAt, passes, picturesCome, reviewListing } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";

vi.mock("../../telemetry/report", () => ({ report: vi.fn(), flush: vi.fn() }));
// Each listing's address is a page view of its own, as in the app.
vi.mock("../../telemetry/start", () => ({
  openView: () => ({ id: "5e55.71e3", page: { pattern: "/batches/:id/review/:row?" } }),
  wasHiddenSince: () => false,
  pageUsable: vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(report).mockClear();
});
afterEach(() => void vi.useRealTimers());

const waits = () =>
  vi
    .mocked(report)
    .mock.calls.filter(([{ kind }]) => kind === "wait")
    .map(([{ name, attributes }]) => [name, attributes?.finished]);

const four = () => ["moth", "rain", "lake", "fern"].map((name) => reviewListing(name));
const DONE = ["next listing", true];
const GIVEN_UP = ["next listing", false];

it("times a press until the next listing's first image is painted", async () => {
  await openReview(four());
  press("Enter");
  await passes(300);
  expect(waits()).toEqual([]);

  picturesCome();
  await passes(40);
  expect(waits()).toEqual([DONE]);
  expect(vi.mocked(report).mock.calls[0]?.[0].duration_ms).toBeGreaterThanOrEqual(300);
});

it("times it on a phone too", async () => {
  const photo = [image("photo", "Cafe")];
  await openOnPhone([reviewListing("moth", { images: photo }), reviewListing("rain")]);
  await pressMain();
  expect(waits()).toEqual([]);
  picturesCome();
  await passes(40);
  expect(waits()).toEqual([DONE]);
});

it("gives a wait up when the seller goes on, leaves, or the image fails", async () => {
  const { router } = await openReview(four());
  press("j");
  press("j");
  expect(waits()).toEqual([GIVEN_UP]);

  const first = screen.getByRole("region", { name: "First image, title and lead" });
  first.querySelectorAll("img").forEach((picture) => fireEvent.error(picture));
  expect(waits()).toEqual([GIVEN_UP, GIVEN_UP]);

  press("j");
  await act(() => router.navigate("/batches/spring"));
  expect(waits()).toEqual([GIVEN_UP, GIVEN_UP, GIVEN_UP]);
});

it("doesn't wait for an image a listing hasn't got", async () => {
  await openReview([reviewListing("moth"), reviewListing("bare", { images: [] })]);
  press("j");
  await passes(40);
  expect(waits()).toEqual([DONE]);
});

it("times nothing for the last screen", async () => {
  await openReview([reviewListing("moth")]);
  press("j");
  press("Enter");
  await screen.findByRole("heading", { name: /approved$/ });
  expect(waits()).toEqual([]);
});

it("times nothing for a press that words which can't be saved held up", async () => {
  await openReview(four());
  const title = screen.getByRole("textbox", { name: "Title" });
  act(() => title.focus());
  fireEvent.change(title, { target: { value: "x".repeat(141) } });
  act(() => title.blur());
  press("j");
  expect(title).toBeInTheDocument();
  fireEvent.change(title, { target: { value: "Short enough" } });
  press("j");
  await screen.findByRole("heading", { name: "The title of rain" });
  await lookedAt();
  expect(waits()).toEqual([DONE]);
});
