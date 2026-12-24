import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { galleryPicture } from "../../media";
import { image, review, reviewListing, serveReview } from "../../test/review";
import { renderAt } from "../../test/router";
import { ReviewPage } from "./ReviewPage";

/** Pictures held outside the document, in the order they were asked for. */
let held: string[];

class FakePicture {
  fetchPriority = "auto";
  private address = "";
  get src() {
    return this.address;
  }
  set src(address: string) {
    this.address = address;
    if (address) held.push(address);
  }
  decode = () => Promise.resolve();
}

beforeEach(() => {
  held = [];
  vi.stubGlobal("Image", FakePicture);
});
afterEach(() => vi.unstubAllGlobals());

const IMAGES = [
  image("colour", "Folded", "Ivory"),
  image("video", "Clip"),
  image("photo", "Cafe", "Ivory"),
];
const listings = ["moth", "rain", "lake", "hike"].map((name) =>
  reviewListing(name, { images: IMAGES }),
);
const [moth, rain, lake, hike] = listings as [
  (typeof listings)[0],
  (typeof listings)[0],
  (typeof listings)[0],
  (typeof listings)[0],
];

const pictureOf = (listing: typeof moth, at: number, size: "editor" | "tile") =>
  galleryPicture(listing, IMAGES[at]?.entry ?? "", { size });
const large = (listing: typeof moth) => pictureOf(listing, 0, "editor");
const wall = (listing: typeof moth) => [
  pictureOf(listing, 2, "tile"),
  pictureOf(listing, 0, "tile"),
];

async function opened(changed: string[] = []) {
  const server = serveReview(() => review(listings)).on(
    "GET",
    "/api/listings/{name}/scene-preview/check",
    ({ params }) => ({ changed: changed.includes(params["name"] ?? "") }),
  );
  renderAt("/batches/spring/review/row-moth", { "/batches/:id/review/:row?": <ReviewPage /> });
  await screen.findByRole("heading", { name: moth.title });
  return server;
}

const checksOf = (server: Awaited<ReturnType<typeof opened>>, name: string) =>
  server.sent("GET", `/api/listings/${name}/scene-preview/check`);
const leftImage = () =>
  within(screen.getByRole("group", { name: "The image" }))
    .getByRole("img")
    .getAttribute("src");

it("holds what is likely to be wanted next, the likeliest first", async () => {
  await opened();
  await waitFor(() => expect(held).toContain(wall(hike)[1]));
  expect(held).toEqual([large(rain), large(lake), large(hike), ...wall(rain), ...wall(hike)]);
});

it("checks a first image before it is wanted, so going to it asks nothing", async () => {
  const server = await opened();
  await waitFor(() => expect(checksOf(server, "rain")).toHaveLength(1));
  await waitFor(() => expect(held).toContain(large(rain)));
  fireEvent.keyDown(document.body, { key: "j" });
  expect(leftImage()).toBe(large(rain));
  await act(() => new Promise((done) => setTimeout(done, 200)));
  expect(checksOf(server, "rain")).toHaveLength(1);
});

it("holds the address the page then shows, when the picture was out of date", async () => {
  await opened(["rain"]);
  const fresh = `${large(rain)}&checked=1`;
  await waitFor(() => expect(held).toContain(fresh));
  expect(held).not.toContain(large(rain));
  fireEvent.keyDown(document.body, { key: "j" });
  expect(leftImage()).toBe(fresh);
});

it("keeps the next listing's clip ready, and shows that very one", async () => {
  const made = vi.spyOn(document, "createElement");
  const clips = () => made.mock.calls.filter(([tag]) => tag === "video").length;
  await opened();
  await waitFor(() => expect(held).toContain(large(hike)));
  // The one on the wall, and one for each listing beside it.
  await waitFor(() => expect(clips()).toBe(4));
  fireEvent.keyDown(document.body, { key: "j" });
  const tile = screen.getByRole("button", { name: "Look at Clip" });
  expect(tile.querySelector("video")?.getAttribute("src")).toContain("rain");
  expect(clips()).toBe(4);
});
