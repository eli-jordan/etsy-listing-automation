import { describe, expect, it } from "vitest";
import { menuPlace } from "./menuPlace";

/** Where a ⋯ menu opened from a button inside the page sits (phone editor plan PR 8): under the
 * button, right edges lined up, above it when there's no room below, and never off screen. */
describe("menuPlace", () => {
  const screen = { width: 390, height: 844 };
  const button = { top: 500, bottom: 544, left: 326, right: 370 };

  it("hangs the menu under its button, right edges lined up", () => {
    expect(menuPlace(button, { width: 280, height: 112 }, screen)).toEqual({
      top: 550,
      right: 20,
      above: false,
    });
  });

  it("opens above the button when the menu would run off the bottom", () => {
    const low = { top: 760, bottom: 804, left: 326, right: 370 };
    expect(menuPlace(low, { width: 280, height: 112 }, screen)).toEqual({
      top: 642,
      right: 20,
      above: true,
    });
  });

  it("keeps the menu on screen from a point near the left edge", () => {
    const finger = { top: 300, bottom: 300, left: 40, right: 40 };
    expect(menuPlace(finger, { width: 280, height: 112 }, screen)).toEqual({
      top: 306,
      right: 102,
      above: false,
    });
  });
});
