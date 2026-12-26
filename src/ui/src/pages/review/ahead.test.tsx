import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { galleryPicture } from "../../media";
import {
  framesAre,
  image,
  review,
  reviewListing,
  serveReview,
  sharedVideo,
} from "../../test/review";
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
  decode() {
    return Promise.resolve();
  }
}

beforeEach(() => {
  held = [];
  vi.stubGlobal("Image", FakePicture);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

async function opened(changed: string[] = [], batch = listings) {
  const server = serveReview(() => review(batch)).on(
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
  const other = pictureOf(moth, 2, "editor");
  await waitFor(() => expect(held).toContain(other));
  expect(held).toEqual([
    ...[rain, lake, hike].map(large),
    ...[rain, hike].flatMap(wall),
    // The listing's own other images come last, for a press on its wall.
    other,
  ]);
});

it("holds where Enter goes before the listing beside it", async () => {
  const approved = [moth, { ...rain, reviewed: true }, { ...lake, reviewed: true }, hike];
  const fern = reviewListing("fern", { images: IMAGES });
  const sage = reviewListing("sage", { images: IMAGES, reviewed: true });
  await opened([], [...approved, fern, sage]);
  await waitFor(() => expect(held).toContain(wall(sage)[1]));
  expect(held.slice(0, 10)).toEqual([
    ...[hike, rain, lake, sage].map(large),
    ...[hike, rain, sage].flatMap(wall),
  ]);
});

it("never holds a video every listing has as a picture", async () => {
  const film = sharedVideo("Size film");
  const withFilm = listings.map((listing) => ({ ...listing, images: [...IMAGES, film] }));
  await opened([], withFilm);
  await waitFor(() => expect(held).toContain(pictureOf(moth, 2, "editor")));
  expect(held.filter((address) => address.endsWith(".mp4"))).toEqual([]);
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

describe("a clip beside", () => {
  let made: HTMLVideoElement[];
  /** The browser has the frame half a second in. */
  const comes = (clip: HTMLVideoElement | undefined) => clip && fireEvent.seeked(clip);
  const clipOf = (name: string) =>
    made.find((clip) => clip.getAttribute("src")?.includes(`/${name}/`));
  const tile = () => screen.getByRole("button", { name: "Look at Clip" });

  beforeEach(() => {
    made = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string, options) => {
      const element = create(tag, options);
      if (element instanceof HTMLVideoElement) made.push(element);
      return element;
    });
    framesAre("black");
  });

  it("is there as a still in the press that goes to its listing", async () => {
    await opened();
    await waitFor(() => expect(clipOf("rain")).toBeDefined());
    comes(clipOf("rain"));
    const before = made.length;
    fireEvent.keyDown(document.body, { key: "j" });
    expect(tile().querySelector("canvas")).not.toBeNull();
    expect(made).toHaveLength(before);
  });

  it("gives its connection back once its still is drawn, the one on screen too", async () => {
    await opened();
    await waitFor(() => expect(clipOf("rain")).toBeDefined());
    const clips = [clipOf("moth"), clipOf("rain")];
    clips.forEach(comes);
    expect(clips.map((clip) => clip?.getAttribute("src"))).toEqual([null, null]);
    expect(tile().querySelector("canvas")).not.toBeNull();
  });

  it("says that it didn't load when that was known before its listing came", async () => {
    await opened();
    await waitFor(() => expect(clipOf("rain")).toBeDefined());
    const clip = clipOf("rain");
    if (clip) fireEvent.error(clip);
    fireEvent.keyDown(document.body, { key: "j" });
    expect(screen.getByRole("button", { name: "Retry Clip" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry Clip" }));
    comes(clipOf("rain"));
    expect(tile().querySelector("canvas")).not.toBeNull();
  });

  it("waits for the first images beside it, and only the nearest two are drawn", async () => {
    const waiting: (() => void)[] = [];
    vi.spyOn(FakePicture.prototype, "decode").mockImplementation(
      () => new Promise((done) => waiting.push(done)),
    );
    await opened();
    await waitFor(() => expect(held).toContain(large(rain)));
    expect(clipOf("rain")).toBeUndefined();
    await act(async () => waiting.shift()?.());
    await act(async () => waiting.shift()?.());
    expect(held).toEqual([large(rain), large(lake), large(hike)]);
    expect(clipOf("rain")).toBeUndefined();
    await act(async () => waiting.shift()?.());
    expect(clipOf("rain")).toBeDefined();
    expect(clipOf("hike")).toBeDefined();
    expect(clipOf("lake")).toBeUndefined();
  });
});
