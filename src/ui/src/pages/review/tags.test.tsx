import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { refusal } from "../../test/api";
import { reviewListing } from "../../test/review";
import { allSaved, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const TAGS = ["moth shirt", "moon tee", "witchy gift"];
const two = (tags = TAGS) => [reviewListing("moth", { tags }), reviewListing("rain")];

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () => screen.queryByRole("dialog", { name: "Tags" });
const input = () => screen.queryByRole<HTMLInputElement>("textbox", { name: "Add a tag" });
const shown = () =>
  within(panel() as HTMLElement)
    .queryAllByRole("button")
    .map((each) => each.getAttribute("aria-label"));
const sent = ({ server }: Awaited<ReturnType<typeof openReview>>) =>
  server.sent("PUT", "/api/batches/spring/rows/row-moth/words").map(({ body }) => body);

async function opened(tags = TAGS) {
  const batch = await openReview(two(tags));
  fireEvent.click(button(/^\d* ?(No )?tags?$/));
  return batch;
}
function add(text: string) {
  fireEvent.change(input() as HTMLElement, { target: { value: text } });
  fireEvent.keyDown(input() as HTMLElement, { key: "Enter" });
}

it("opens the tags, with the cursor where one is added", async () => {
  await opened();
  expect(shown()).toEqual(TAGS.map((tag) => `Remove ${tag}`));
  expect(input()).toHaveFocus();
  fireEvent.click(button("3 tags"));
  expect(panel()).toBeNull();
});

it("takes one out and adds others, which show before the answer", async () => {
  const batch = await opened();
  fireEvent.click(button("Remove moon tee"));
  await waitFor(() => expect(button("2 tags")).toBeInTheDocument());
  add("celestial, moth gift");
  await waitFor(() => expect(button("4 tags")).toBeInTheDocument());
  expect(input()).toHaveValue("");
  await allSaved();
  expect(sent(batch)).toEqual([
    { tags: ["moth shirt", "witchy gift"] },
    { tags: ["moth shirt", "witchy gift", "celestial", "moth gift"] },
  ]);
});

it("keeps what Etsy wouldn't take in the field, and stays open with it", async () => {
  const batch = await opened();
  add("Moth shirt");
  expect(screen.getByRole("alert")).toHaveTextContent('"Moth shirt" is already there.');
  fireEvent.mouseDown(document.body);
  expect(input()).toHaveValue("Moth shirt");
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(panel()).toBeNull();
  expect(sent(batch)).toEqual([]);
});

it("adds what is in the field when the seller presses beside the panel", async () => {
  const batch = await opened();
  fireEvent.change(input() as HTMLElement, { target: { value: "celestial" } });
  fireEvent.mouseDown(button("Approve and next"));
  fireEvent.click(button("Approve and next"));
  await waitFor(() => expect(panel()).toBeNull());
  await allSaved();
  expect(sent(batch)).toEqual([{ tags: [...TAGS, "celestial"] }]);
  // The press closed the panel, and approved nothing.
  expect(batch.listings()[0]?.reviewed).toBe(false);
});

it("has no field for a fourteenth", async () => {
  await opened(Array.from({ length: 13 }, (_, at) => `tag ${at}`));
  expect(input()).toBeNull();
  expect(screen.getByText("13 of 13. Take one out to add another.")).toBeInTheDocument();
  press("Enter");
  press("j");
  expect(panel()).toBeInTheDocument();
  act(() => button("Remove tag 12").focus());
  fireEvent.click(button("Remove tag 12"));
  await waitFor(() => expect(button("Remove tag 11")).toHaveFocus());
  expect(input()).toBeInTheDocument();
  await allSaved();
});

it("says which tag wasn't added, and puts the others back", async () => {
  const batch = await opened();
  batch.server.on("PUT", "/api/batches/{batch_id}/rows/{row}/words", () =>
    refusal(422, "The file can't be written."),
  );
  add("celestial");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    'Not added: "celestial". The file can\'t be written.',
  );
  expect(button("3 tags")).toBeInTheDocument();
});
