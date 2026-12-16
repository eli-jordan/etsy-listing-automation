import Konva from "konva";
import { expect, test } from "vitest";
import { build, finish } from "./build";
import { describeElement } from "./describe";
import { newImage } from "./model";

test("the imperative builder creates real Konva groups and finishes centred crop geometry", async () => {
  const photo = describeElement(newImage("photo", { x: 100, y: 200 }));
  if (!photo) throw new Error("Missing image description");
  const group = await build(
    Konva,
    { className: "Group", attrs: { id: "group" }, children: [photo] },
    async () => ({ width: 200, height: 100 }),
  );
  expect(group.getClassName()).toBe("Group");
  if (!(group instanceof Konva.Group)) throw new Error("Expected group");
  const image = group.findOne<Konva.Image>("Image");
  expect(image?.crop()).toEqual({ x: 50, y: 0, width: 100, height: 100 });
  expect(image?.offset()).toEqual({ x: 350, y: 350 });
  group.destroy();
});

test("contain fitting preserves the whole image and centres the measured node", async () => {
  const node = await build(
    Konva,
    { className: "Image", attrs: { src: "art", width: 100, height: 100, fit: "contain" } },
    async () => ({ width: 200, height: 100 }),
  );
  expect(node.size()).toEqual({ width: 100, height: 50 });
  expect(node.offset()).toEqual({ x: 50, y: 25 });
  finish(Konva, node, { anchor: "center" }, null);
  expect(node.offset()).toEqual({ x: 50, y: 25 });
  node.destroy();
});
