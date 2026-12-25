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

/** The first image, a photo and a colour in the mockup of the review, by window. */
type Mockup = Record<Window, [picture: number, photo: number, colour: number]>;

const CASES: [name: string, batch: Sized[], mockup: Mockup][] = [
  [
    "ten listings like the mockup's",
    [listing(8, 10), listing(8, 4), listing(7, 10)],
    {
      "1280x720": [460, 134.5, 106],
      "1366x768": [533, 147.8, 116.6],
      "1440x790": [517, 149.3, 117.8],
      "1440x900": [620, 180, 142.4],
      "1920x1080": [838, 230, 182.4],
    },
  ],
  [
    "the fullest gallery Etsy takes",
    [listing(10, 10), listing(1, 2)],
    {
      "1280x720": [461, 120.2, 120.2],
      "1366x768": [533, 132.2, 132.2],
      "1440x790": [518, 133.6, 133.6],
      "1440x900": [526, 161.2, 161.2],
      "1920x1080": [781, 206.2, 206.2],
    },
  ],
  [
    "the longest title and lead",
    [listing(8, 10), listing(8, 10, LONGEST)],
    {
      "1280x720": [434, 134.5, 106],
      "1366x768": [503, 147.8, 116.6],
      "1440x790": [511, 149.3, 117.8],
      "1440x900": [610, 180, 142.4],
      "1920x1080": [824, 230, 182.4],
    },
  ],
  [
    "no colours",
    [listing(8, 0)],
    {
      "1280x720": [400, 195, 0],
      "1366x768": [400, 216.5, 0],
      "1440x790": [400, 235, 0],
      "1440x900": [645, 233.7, 0],
      "1920x1080": [837, 293.7, 0],
    },
  ],
  [
    "no photos",
    [listing(0, 10)],
    {
      "1280x720": [400, 0, 154.4],
      "1366x768": [400, 0, 171.6],
      "1440x790": [400, 0, 186.4],
      "1440x900": [400, 0, 186.4],
      "1920x1080": [742, 0, 269.5],
    },
  ],
  [
    "one image each",
    [listing(1, 0), listing(0, 1)],
    {
      "1280x720": [400, 0, 0],
      "1366x768": [400, 0, 0],
      "1440x790": [400, 0, 0],
      "1440x900": [400, 0, 0],
      "1920x1080": [400, 0, 0],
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

describe.each(CASES)("the sizes for %s", (_, batch, mockup) => {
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

  it.each(WINDOWS)("are as large as the mockup's at %s", (name) => {
    const { picture, photo, colour } = wallSizes(batch, sizeOf(name));
    const [mockPicture, mockPhoto, mockColour] = mockup[name];
    expect(picture).toBeGreaterThanOrEqual(mockPicture - 4);
    expect(photo).toBeGreaterThanOrEqual(mockPhoto - 4);
    expect(colour).toBeGreaterThanOrEqual(mockColour - 4);
  });
});

it("gives a batch of single images the room a wall would take", () => {
  const { picture } = wallSizes([listing(1, 0)], { width: 1440, height: 900 });
  expect(picture).toBeGreaterThan(600);
});

it("leaves the longest words their lines under the first image", () => {
  const window = { width: 1440, height: 900 };
  const short = wallSizes([listing(8, 10, { title: "Short", lead: "Short" })], window);
  const long = wallSizes([listing(8, 10, LONGEST)], window);
  expect(long.picture).toBeLessThan(short.picture);
  expect([long.wall, long.photo]).toEqual([short.wall, short.photo]);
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
