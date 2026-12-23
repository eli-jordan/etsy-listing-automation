import { beforeEach, expect, it } from "vitest";
import { recents, remember, thingAt } from "./recents";

beforeEach(() => localStorage.clear());

it.each([
  ["/listings/moon-phases", "/listings/moon-phases"],
  ["/listings/moon-phases/pricing", "/listings/moon-phases"],
  ["/orders/4271093384", "/orders/4271093384"],
  ["/batches/b1", "/batches/b1"],
  ["/batches/b1/add", "/batches/b1"],
  ["/batches/staging/s1", "/batches/staging/s1"],
  ["/listings/deploy/run-1", null],
  ["/listings/new", null],
  ["/batches/new", null],
  ["/listings", null],
  ["/listing-templates/tee", null],
  ["/", null],
])("knows what the page at %s is about", (path, thing) => {
  expect(thingAt(path)).toBe(thing);
});

it("remembers the newest first, each once, and only so many", () => {
  for (const n of [1, 2, 3, 1]) remember(`/orders/${n}`);
  expect(recents()).toEqual(["/orders/1", "/orders/3", "/orders/2"]);
  for (let n = 0; n < 30; n++) remember(`/orders/${n}`);
  expect(recents()).toHaveLength(12);
});
