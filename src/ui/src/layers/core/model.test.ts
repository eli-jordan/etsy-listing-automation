import { expect, test } from "vitest";
import { attrOf, attrsOf, newArt, newComponent, newImage, newShape, newText } from "./model";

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
  expect(attrOf("text", "opacity")).toMatchObject({ kind: "number", default: 1, factor: 100 });
  expect(attrsOf("shape").map((a) => a.key)).toContain("shape");
});
