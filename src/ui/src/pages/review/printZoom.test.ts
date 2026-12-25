import { describe, expect, it } from "vitest";
import { needsLarger, type Room, roomOf, zoomTo } from "./printZoom";

const SQUARE: Room = { across: 1, down: 1 };
const at = (x: number, y: number, width = 26) => ({ x, y, width });

describe("a print is brought to the middle of its place", () => {
  it.each([
    ["in the middle", at(50, 50), 0, 0],
    ["high", at(50, 30), 0, 40],
    ["low", at(50, 65), 0, -30],
    ["left of the middle", at(40, 50), 20, 0],
    ["low and right of the middle", at(60, 70), -20, -40],
  ])("when it is %s", (_, print, x, y) => {
    const zoom = zoomTo(print, SQUARE);
    expect(zoom.scale).toBeCloseTo(2);
    expect(zoom.x).toBeCloseTo(x);
    expect(zoom.y).toBeCloseTo(y);
  });

  it("but never so far that the photo's edge comes into it", () => {
    // Twice the size, the photo has half of its place to spare on each side.
    expect(zoomTo(at(90, 10), SQUARE)).toMatchObject({ x: -50, y: 50 });
  });
});

describe("how close it comes", () => {
  it("has the print fill about half the width", () => {
    expect(zoomTo(at(50, 50, 40), SQUARE).scale * 40).toBeCloseTo(52);
  });

  it("is at most 2.1 times, for a small print", () => {
    expect(zoomTo(at(50, 50, 8), SQUARE).scale).toBeCloseTo(2.1);
  });

  it("leaves a print that fills more than that as it is, and doesn't shrink it", () => {
    const zoom = zoomTo(at(45, 60, 80), SQUARE);
    expect(zoom.scale).toBe(1);
    expect([zoom.x, zoom.y].map(Math.abs)).toEqual([0, 0]);
  });
});

describe("a photo that isn't square", () => {
  it("is measured over what a tile cuts off it", () => {
    // Upright, 4 to 5: a tile as wide as the photo shows 80% of its height.
    const room = roomOf(0.8, "cover");
    expect(room).toEqual({ across: 1, down: 1.25 });
    // The print is 20% of 1.25 heights over the middle, so half a tile at twice the size.
    expect(zoomTo(at(50, 30), room).y).toBeCloseTo(50);
    expect(zoomTo(at(50, 5), room).y).toBeCloseTo(75);
  });

  it("is measured with the margins it has where it is whole", () => {
    // On its side, 5 to 4: it takes 80% of a square's height.
    const room = roomOf(1.25, "contain");
    expect(room).toEqual({ across: 1, down: 0.8 });
    expect(zoomTo(at(50, 40), room).y).toBeCloseTo(16);
    expect(zoomTo(at(50, 10), room).y).toBeCloseTo(30);
  });

  it("stays in the middle where it doesn't fill its place even close up", () => {
    const zoom = zoomTo(at(50, 20), roomOf(2.5, "contain"));
    expect(zoom.y).toBeCloseTo(0);
  });

  it("is zoomed by the width the print has on it, not on the photo", () => {
    // On its side a tile cuts its ends off, so the print is a quarter wider there.
    expect(zoomTo(at(50, 50, 26), roomOf(1.25, "cover")).scale).toBeCloseTo(1.6);
  });
});

describe("the next size of a picture", () => {
  it("is for one drawn more than 1.3 times its own pixels", () => {
    expect(needsLarger("tile", 400, 1)).toBe(false);
    expect(needsLarger("tile", 480, 1)).toBe(true);
    expect(needsLarger("tile", 240, 2)).toBe(true);
    expect(needsLarger("editor", 1100, 1)).toBe(false);
    expect(needsLarger("editor", 600, 2)).toBe(true);
  });
});
