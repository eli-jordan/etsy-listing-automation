import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { passes, reviewListing } from "../../test/review";
import { openReview, press } from "../../test/reviewPage";
import { reviewPlace } from "../editor/wayBack";
import { fullEditorUrl, imageEditorUrl } from "./editorUrls";

const large = () => within(screen.getByRole("group", { name: "The image" }));
const wall = () => within(screen.getByRole("region", { name: "Images" }));
const edit = () => screen.getByRole("link", { name: "Edit" });
const MOTH = "review=spring%2Frow-moth";
const CRIMSON = { image: "folded-crimson", changed: true };

const two = (over: Partial<ReviewListing> = {}) => [
  reviewListing("moth", over),
  reviewListing("fern"),
];

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

const at = ({ state }: Awaited<ReturnType<typeof openReview>>["router"]) =>
  state.location.pathname + state.location.search;

describe("Edit", () => {
  it("opens the image at the left in the editor, and the browser's Back has it there again", async () => {
    const { router } = await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Look at Folded, Crimson" }));
    fireEvent.click(edit());
    expect(at(router)).toBe(`/listings/moth/images?${MOTH}&image=folded-crimson`);
    await act(() => router.navigate(-1));
    expect(at(router)).toBe("/batches/spring/review/row-moth?image=folded-crimson");
    await screen.findByRole("group", { name: "The image" });
    expect(large().getByText("Crimson")).toBeInTheDocument();
  });

  it("is in the large view too", async () => {
    await openReview(two());
    press(" ");
    const view = within(screen.getByRole("dialog", { name: "Folded, Ivory" }));
    expect(view.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      `/listings/moth/images?${MOTH}&image=folded-ivory`,
    );
  });

  it("isn't there for a video or an image every listing has", async () => {
    await openReview(two());
    fireEvent.click(wall().getByRole("button", { name: "Look at Clip" }));
    expect(large().getByRole("button", { name: /^Flag/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    press("ArrowLeft");
    expect(edit()).toBeInTheDocument();
    press(" ");
    press("ArrowLeft");
    expect(screen.getByRole("dialog", { name: "Size guide" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });

  it("saves a title that is being written before it goes", async () => {
    const batch = await openReview(two());
    const title = screen.getByRole("textbox", { name: "Title" });
    title.focus();
    fireEvent.change(title, { target: { value: "Half a title" } });
    fireEvent.click(edit());
    await waitFor(() => expect(batch.router.state.location.pathname).toBe("/listings/moth/images"));
    expect(batch.listings()[0]?.title).toBe("Half a title");
  });
});

it("opens the full editor with the way back to the image that is looked at", async () => {
  const { router } = await openReview(two());
  press("ArrowRight");
  fireEvent.click(screen.getByRole("link", { name: "Full editor" }));
  const { pathname, search } = router.state.location;
  expect(pathname).toBe("/listings/moth");
  await act(() => router.navigate(-1));
  expect(at(router)).toBe(reviewPlace(search)?.to);
  expect(search).toContain("image=folded-crimson");
});

describe("the editor's addresses", () => {
  const listing = { row: "r 1", name: "moth & moon" };

  it("lead back to the last screen for a listing opened there", () => {
    const back = (url: string) => reviewPlace(url.slice(url.indexOf("?")))?.to;
    const place = { batch: "spring", listing, image: "one" };
    expect(back(fullEditorUrl(place))).toBe("/batches/spring/review/r%201?image=one");
    expect(back(fullEditorUrl({ ...place, end: true }))).toBe("/batches/spring/review/end");
    expect(back(fullEditorUrl({ ...place, image: null }))).toBe("/batches/spring/review/r%201");
  });

  it("open the image's own page on a phone", () => {
    const place = { batch: "spring", listing, image: "one", end: true };
    expect(imageEditorUrl(place, true)).toBe(
      "/listings/moth%20%26%20moon/images/one?review=spring%2Fr+1&image=one&end=1",
    );
    expect(imageEditorUrl(place, false)).toBe(
      "/listings/moth%20%26%20moon/images?review=spring%2Fr+1&image=one&end=1",
    );
  });
});

describe("a flagged image that has changed", () => {
  it("says so at the left, on the wall and in the large view, until it is approved", async () => {
    const batch = await openReview(two({ flags: [CRIMSON] }));
    expect(screen.queryByText("Image changed")).toBeNull();
    const tile = wall().getByRole("button", { name: "Look at Folded, Crimson, changed" });
    expect(tile).toHaveTextContent("Changed");
    fireEvent.click(tile);
    expect(large().getByText("Image changed")).toBeInTheDocument();
    press(" ");
    const view = within(screen.getByRole("dialog", { name: "Folded, Crimson" }));
    expect(view.getByText("Image changed")).toBeInTheDocument();
    expect(view.getByRole("button", { name: "Folded, Crimson, changed" })).toBeInTheDocument();
    press("Escape");
    await passes(500);
    fireEvent.click(screen.getByRole("button", { name: /^Approve and next/ }));
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
    press("k");
    expect(await screen.findByDisplayValue("The title of moth")).toBeInTheDocument();
    expect(screen.queryByText(/changed/i)).toBeNull();
  });

  it("says it is flagged once it is flagged again", async () => {
    await openReview(two({ flags: [{ ...CRIMSON, image: "folded-ivory" }] }));
    expect(large().getByText("Image changed")).toBeInTheDocument();
    press("f");
    expect(large().getByRole("button", { name: /^Flagged/ })).toBeInTheDocument();
    expect(screen.queryByText("Image changed")).toBeNull();
  });
});
