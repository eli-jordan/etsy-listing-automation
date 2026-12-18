import { expect, test } from "vitest";
import { attrsOf, newArt, newComponent, newImage, newShape, newText } from "./model";
import type { Element } from "./types";

test("new layers use centred coordinates and the schema exposes every editable attribute", () => {
  expect(newText({}, { x: 10, y: 20 })).toMatchObject({
    type: "text",
    x: 10,
    y: 20,
    width: 900,
    fontSize: 100,
    visible: true,
  });
  expect(newImage("photo.png", { x: 0, y: 0 }, { width: 200, height: 100 })).toMatchObject({
    width: 700,
    height: 350,
    fit: "cover",
  });
  expect(newArt("sticker:test", { x: 0, y: 0 })).toMatchObject({ width: 360, height: 360 });
  expect(newShape("line", { x: 1, y: 2 })).toMatchObject({ shape: "line", strokeWidth: 14 });
  expect(newShape("rect", { x: 1, y: 2 })).toMatchObject({ width: 500, height: 320 });
  expect(newComponent({ id: "card" }, { x: 1, y: 2 })).toMatchObject({
    type: "component",
    component: "card",
    values: {},
  });
  expect(attrsOf("shape").map((a) => a.key)).toContain("shape");
});

test.each([
  [newImage, { width: 4500, height: 5400 }, { width: 750, height: 900 }],
  [newArt, { width: 2048, height: 1024 }, { width: 900, height: 450 }],
])(
  "a new picture layer's box is the same from the editor's smaller copy as from the file",
  (make, file, copy) => {
    const box = ({ width, height }: Element) => ({ width, height });
    expect(box(make("p.png", { x: 0, y: 0 }, copy))).toEqual(
      box(make("p.png", { x: 0, y: 0 }, file)),
    );
  },
);
