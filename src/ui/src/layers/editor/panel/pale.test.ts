import { expect, it } from "vitest";
import { isPale } from "./pale";

const CLEAR = [0, 0, 0, 0];
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const pixels = (...counts: [number[], number][]) =>
  counts.flatMap(([pixel, count]) => Array.from({ length: count }, () => pixel).flat());

it.each([
  ["a white arrow", pixels([CLEAR, 90], [WHITE, 10]), true],
  ["a thin white line, drawn faintly", pixels([CLEAR, 90], [[255, 255, 255, 30], 10]), true],
  ["a white bubble with a dark outline", pixels([WHITE, 90], [BLACK, 10]), false],
  ["a yellow star", pixels([CLEAR, 50], [[247, 195, 25, 255], 50]), false],
  ["a black arrow", pixels([CLEAR, 90], [BLACK, 10]), false],
  ["an empty picture", pixels([CLEAR, 100]), false],
])("knows whether %s is too light for a light tile", (_, rgba, pale) => {
  expect(isPale(rgba)).toBe(pale);
});
