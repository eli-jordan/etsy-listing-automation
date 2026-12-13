import { expect, test } from "vitest";
import {
  arcPath,
  describeElement,
  describeScene,
  konvaAttrs,
  sizedSvg,
  sourcesOf,
} from "./describe";
import { newArt, newImage, newShape, newText } from "./model";

test("every element and curved text becomes a shared drawing description", () => {
  expect(describeElement(newText({ text: "Hello" }, { x: 10, y: 20 }))).toMatchObject({
    className: "Text",
    attrs: { text: "Hello", anchor: "center", x: 10, y: 20 },
  });
  expect(describeElement(newText({ text: "Hello", arc: -110 }, { x: 0, y: 0 }))).toMatchObject({
    className: "TextPath",
    attrs: { textBaseline: "middle", align: "center" },
  });
  expect(describeElement(newImage("photo.png", { x: 0, y: 0 }))).toMatchObject({
    className: "Image",
    attrs: { src: "photo.png", fit: "cover", offsetX: 350, offsetY: 350 },
  });
  expect(describeElement(newArt("sticker:test", { x: 0, y: 0 }))).toMatchObject({
    className: "Image",
    attrs: { fit: "contain" },
  });
  for (const [shape, className] of [
    ["rect", "Rect"],
    ["ellipse", "Ellipse"],
    ["line", "Line"],
    ["triangle", "Line"],
    ["star", "Line"],
  ]) {
    expect(describeElement(newShape(shape ?? "", { x: 0, y: 0 }))?.className).toBe(className);
  }
  expect(
    describeScene({ background: "base.png", size: { width: 64, height: 64 }, nodes: [] }),
  ).toMatchObject([{ className: "Image", attrs: { src: "base.png", locked: true } }]);
  expect(sizedSvg('<svg width="20" height="30" viewBox="0 0 20 30"></svg>')).toBe(
    '<svg viewBox="0 0 20 30" width="1024" height="1024"></svg>',
  );
});

test("description includes groups, missing picture placeholders, outlines and shadows", () => {
  const picture = newImage("photo.png", { x: 50, y: 50 });
  const group = {
    type: "group" as const,
    id: "g",
    x: 100,
    y: 150,
    rotation: 20,
    scale: 2,
    width: 100,
    height: 100,
    children: [picture],
  };
  const specs = describeScene({ size: { width: 200, height: 200 }, nodes: [group] });
  expect(specs[0]).toMatchObject({ className: "Group", attrs: { offsetX: 50, scaleX: 2 } });
  expect(sourcesOf(specs)).toEqual(["photo.png"]);
  expect(konvaAttrs({ src: "x", anchor: "center", locked: true, x: 10, fit: "cover" })).toEqual({
    x: 10,
  });
  expect(describeElement({ ...picture, src: null })).toBeNull();
  expect(describeElement({ ...picture, src: null }, { placeholders: true })?.className).toBe(
    "Rect",
  );
  expect(describeElement(newText({ outline: 0.5, shadow: 0.5 }, { x: 0, y: 0 }))).toMatchObject({
    attrs: { shadowEnabled: true, strokeWidth: expect.closeTo(7), fillAfterStrokeEnabled: true },
  });
  expect(arcPath(100, 180)).toBe("M -4.98 47.35 A 31.83 31.83 0 1 1 4.98 47.35");
});
