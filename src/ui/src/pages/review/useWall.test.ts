import { describe, expect, it } from "vitest";
import { readyAcross, type Sized, wallSizes } from "./useWall";

const WORDS = {
  title:
    "After Rain Trail Club Shirt, Retro Mountain Hiking Tee, Comfort Colors T-Shirt, Outdoorsy Nature Lover Gift",
  lead: "This after rain trail club shirt is a retro mountain hiking tee for people who set off while the path is still wet, with a striped sun over snowy peaks on a soft Comfort Colors shirt.",
};
const LONGEST = {
  title: `${WORDS.title}, National Park Camping Crew Tee`,
  lead: "This after rain trail club shirt is a retro mountain hiking tee for people who set off while the path is still wet, with a striped sun over snowy peaks and a row of dark pines, printed on a soft, garment-dyed Comfort Colors shirt that feels worn in from the first day.",
};

const listing = (photos: number, colours: number, words = WORDS): Sized => ({
  ...words,
  images: [
    ...Array.from({ length: photos }, () => ({ kind: "photo" as const })),
    ...Array.from({ length: colours }, () => ({ kind: "colour" as const })),
  ],
});

const WINDOWS = ["1280x720", "1366x768", "1440x790", "1440x900", "1920x1080"] as const;
type Window = (typeof WINDOWS)[number];

/** At least these for the first image and a photo, by window. */
type Least = Record<Window, [picture: number, photo: number]>;

const CASES: [name: string, batch: Sized[], least: Least][] = [
  [
    "eight photos and as many colours, as most listings have",
    [listing(8, 8), listing(7, 6)],
    {
      "1280x720": [440, 175],
      "1366x768": [520, 180],
      "1440x790": [510, 200],
      "1440x900": [560, 190],
      "1920x1080": [760, 260],
    },
  ],
  [
    "ten listings like the mockup's",
    [listing(8, 10), listing(8, 4), listing(7, 10)],
    {
      "1280x720": [430, 160],
      "1366x768": [480, 175],
      "1440x790": [490, 175],
      "1440x900": [560, 190],
      "1920x1080": [760, 260],
    },
  ],
  [
    "the fullest gallery Etsy takes",
    [listing(10, 10), listing(1, 2)],
    {
      "1280x720": [400, 150],
      "1366x768": [480, 150],
      "1440x790": [480, 160],
      "1440x900": [560, 150],
      "1920x1080": [760, 205],
    },
  ],
  [
    "the longest title and lead",
    [listing(8, 10), listing(8, 10, LONGEST)],
    {
      "1280x720": [410, 160],
      "1366x768": [480, 175],
      "1440x790": [490, 175],
      "1440x900": [560, 190],
      "1920x1080": [760, 260],
    },
  ],
  [
    "no colours",
    [listing(8, 0)],
    {
      "1280x720": [440, 175],
      "1366x768": [520, 180],
      "1440x790": [510, 200],
      "1440x900": [560, 190],
      "1920x1080": [760, 260],
    },
  ],
  [
    "one image each",
    [listing(1, 0), listing(0, 1)],
    {
      "1280x720": [400, 0],
      "1366x768": [400, 0],
      "1440x790": [400, 0],
      "1440x900": [560, 0],
      "1920x1080": [760, 0],
    },
  ],
];

const sizeOf = (window: Window) => {
  const [width = 0, height = 0] = window.split("x").map(Number);
  return { width, height };
};

const most = (batch: Sized[], kind: "photo" | "colour") =>
  Math.max(
    ...batch.map(({ images }) =>
      images.length > 1 ? images.filter((image) => image.kind === kind).length : 0,
    ),
  );

/** How high `count` tiles of `size` stand, `across` to a row, each with `under` below it. */
function stands(count: number, across: number, size: number, under = 0): number {
  const rows = Math.ceil(count / across);
  return rows === 0 ? 0 : rows * (size + under) + (rows - 1) * 8;
}

describe.each(CASES)("the sizes for %s", (_, batch, least) => {
  it.each(WINDOWS)("fit a window of %s", (name) => {
    const window = sizeOf(name);
    const wall = wallSizes(batch, window);

    expect(2 * wall.edge + wall.picture + wall.between + wall.wall).toBeLessThanOrEqual(
      window.width,
    );
    const colourName = 24;
    const heading = 45;
    const high =
      stands(most(batch, "photo"), wall.photosAcross, wall.photo) +
      heading +
      stands(most(batch, "colour"), wall.coloursAcross, wall.colour, colourName);
    expect(high).toBeLessThanOrEqual(window.height - wall.head - wall.foot);
    expect(wall.picture).toBeLessThan(window.height - wall.head);
  });

  it.each(WINDOWS)("have a large first image and large photos at %s", (name) => {
    const { picture, photo } = wallSizes(batch, sizeOf(name));
    expect(picture).toBeGreaterThanOrEqual(least[name][0]);
    expect(photo).toBeGreaterThanOrEqual(least[name][1]);
  });
});

it.each(WINDOWS)("shows colours small beside the photos at %s", (name) => {
  for (const batch of [[listing(8, 8)], [listing(8, 10)], [listing(10, 10)], [listing(4, 12)]]) {
    const { photo, colour } = wallSizes(batch, sizeOf(name));
    expect(colour).toBeLessThan(photo / 2);
    expect(colour).toBeGreaterThanOrEqual(70);
  }
});

it("shows colours as large as photos when there are no photos", () => {
  const { photo, colour } = wallSizes([listing(0, 10)], { width: 1440, height: 900 });
  expect(colour).toBe(photo);
  expect(colour).toBeGreaterThan(180);
});

it("gives a batch of single images the room a wall would take", () => {
  const { picture } = wallSizes([listing(1, 0)], { width: 1440, height: 900 });
  expect(picture).toBeGreaterThan(600);
});

it("leaves the longest words their lines under the first image", () => {
  const window = { width: 1440, height: 790 };
  const short = wallSizes([listing(8, 10, { title: "Short", lead: "Short" })], window);
  const long = wallSizes([listing(8, 10, LONGEST)], window);
  expect(long.picture).toBeLessThan(short.picture);
  expect(long.photo).toBeGreaterThanOrEqual(short.photo);
});

it("keeps the first image in a low window, where words too long for it scroll", () => {
  const { picture } = wallSizes([listing(8, 10, LONGEST)], { width: 1280, height: 640 });
  expect(picture).toBeGreaterThanOrEqual(300);
});

describe("the approved listings on the last screen", () => {
  it.each([
    [9, 684, 692, 4],
    [2, 1392, 692, 3],
    [10, 1232, 528, 6],
    [25, 1392, 692, 9],
    [25, 684, 692, 7],
    [25, 400, 200, 9],
  ])("%i in %i x %i stand %i in a row", (count, width, height, across) => {
    expect(readyAcross(count, { width, height })).toBe(across);
  });
});
