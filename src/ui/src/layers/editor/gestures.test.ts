import { describe, expect, it } from "vitest";
import { newArt, newComponent, newImage, newShape, newText } from "../core/model";
import type { Component, Element, Layer, Resolved } from "../core/types";
import {
  aligned,
  canDrag,
  changesOf,
  type Drawn,
  handlesFor,
  moved,
  newLayersOn,
  type Surface,
} from "./gestures";

const AT = { x: 100, y: 200 };
const BOUND = "{listing.field.size}";
const text = { ...newText({ width: 300, fontSize: 48 }, AT), id: "text" };
const curved = { ...text, arc: 120 };
const shape = { ...newShape("rect", AT, { width: 200, height: 100 }), id: "shape" };
const image = { ...newImage("photo.png", AT), id: "image" };
const art = { ...newArt("sticker:heart", AT), id: "art" };
const copy = { ...newComponent({ id: "badge" }, AT, 0.5), id: "copy" };
const group: Resolved = {
  id: "copy",
  type: "group",
  ...AT,
  rotation: 0,
  scale: 0.5,
  width: 400,
  height: 200,
  children: [],
};

const CORNERS = ["bottom-left", "bottom-right", "top-left", "top-right"];
const SIDES = ["middle-left", "middle-right"];
const ALL = [...CORNERS, ...SIDES, "bottom-center", "top-center"];

it("moves layers by a step, and not along an axis that follows a reference", () => {
  expect(moved([copy, { ...shape, y: BOUND }], 10, -1)).toEqual({
    copy: { x: 110, y: 199 },
    shape: { x: 110 },
  });
});

describe("the handles a selection gets", () => {
  it.each<[string, Layer[], string[]]>([
    ["a straight text: its corners and its wrap width", [text], [...CORNERS, ...SIDES]],
    ["a text curved up", [curved], CORNERS],
    ["a text curved down", [{ ...text, arc: -1 }], CORNERS],
    ["a text with too little curve to draw", [{ ...text, arc: 0.5 }], [...CORNERS, ...SIDES]],
    ["a text whose curve follows a reference", [{ ...text, arc: BOUND }], CORNERS],
    ["a shape", [shape], ALL],
    ["a picture", [image], ALL],
    ["a sticker", [art], CORNERS],
    ["a component copy", [copy], CORNERS],
    ["nothing, where Konva shows none", [], ALL],
    ["two texts", [text, curved], ALL],
    ["two copies", [copy, { ...copy, id: "other" }], ALL],
    ["one of every type", [text, shape, image, art, copy], ALL],
  ])("%s", (_name, layers, anchors) => {
    const handles = handlesFor(layers);
    expect([...handles.anchors].sort()).toEqual([...anchors].sort());
    expect(handles.rotate).toBe(true);
  });

  it.each<[string, Partial<Element>, { resize: boolean; rotate: boolean; together: boolean }]>([
    ["x", { x: BOUND }, { resize: false, rotate: true, together: false }],
    ["y", { y: BOUND }, { resize: false, rotate: true, together: false }],
    ["width", { width: BOUND }, { resize: false, rotate: true, together: true }],
    ["height", { height: BOUND }, { resize: false, rotate: true, together: true }],
    ["fontSize", { fontSize: BOUND }, { resize: false, rotate: true, together: true }],
    ["rotation", { rotation: BOUND }, { resize: true, rotate: false, together: false }],
    ["fill", { fill: BOUND }, { resize: true, rotate: true, together: true }],
  ])("with %s bound to a reference", (_key, bound, { resize, rotate, together }) => {
    const layer = { ...shape, ...bound } as Element;
    expect(handlesFor([layer]).anchors.length > 0).toBe(resize);
    expect(handlesFor([layer]).rotate).toBe(rotate);
    // With another layer it turns around their shared centre, which moves it.
    expect(handlesFor([text, layer]).anchors.length > 0).toBe(resize);
    expect(handlesFor([text, layer]).rotate).toBe(together);
  });

  it("gives a locked layer none", () => {
    expect(handlesFor([{ ...shape, locked: true }])).toMatchObject({ anchors: [], rotate: false });
  });

  it("drags a layer only when its whole position is its own", () => {
    expect([text, shape, image, art, copy].every(canDrag)).toBe(true);
    expect(canDrag({ ...shape, x: BOUND } as Element)).toBe(false);
    expect(canDrag({ ...shape, y: BOUND } as Element)).toBe(false);
    expect(canDrag({ ...shape, width: BOUND } as Element)).toBe(true);
  });
});

const still = (el: Element): Drawn => ({
  ...AT,
  rotation: 0,
  scaleX: Number(el.scaleX ?? 1),
  scaleY: Number(el.scaleY ?? 1),
  width: Number(el.width),
});

describe("what a finished gesture changes", () => {
  it.each<[string, Element, Partial<Drawn>, Partial<Layer>]>([
    ["a move", shape, { x: 130.5, y: 180 }, { x: 130.5, y: 180 }],
    ["a turn", shape, { rotation: 45 }, { rotation: 45 }],
    ["a resize by a corner", shape, { scaleX: 1.5, scaleY: 1.5 }, { width: 300, height: 150 }],
    ["a resize by a side", shape, { scaleX: 1.5 }, { width: 300, height: 100 }],
    ["a resize by the top", image, { scaleY: 0.5 }, { width: 700, height: 350 }],
    ["a sticker's resize", art, { scaleX: 2, scaleY: 2 }, { width: 720, height: 720 }],
    ["a resize to nothing", shape, { scaleX: 0.001, scaleY: 0.001 }, { width: 8, height: 8 }],
    [
      "a turned layer's resize",
      { ...shape, rotation: 30 },
      { rotation: 30, scaleX: 1.2, scaleY: 1.2 },
      { rotation: 30, width: 240, height: 120 },
    ],
    [
      "the resize of a layer with a scale of its own",
      { ...shape, scaleX: 0.5, scaleY: 2 },
      { scaleX: 1, scaleY: 3 },
      { width: 400, height: 150 },
    ],
    ["a text's move", text, { x: 130 }, { x: 130 }],
    ["a text's resize", text, { scaleX: 1.5, scaleY: 1.5 }, { width: 450, fontSize: 72 }],
    ["a text's new wrap width", text, { width: 180 }, { width: 180, fontSize: 48 }],
    [
      "a text's resize to nothing",
      text,
      { scaleX: 0.01, scaleY: 0.01 },
      { width: 40, fontSize: 6 },
    ],
    ["a thin layer's move", { ...shape, height: 4 }, { x: 130 }, { x: 130 }],
    ["a small text's move", { ...text, width: 30, fontSize: 4 }, { x: 130 }, { x: 130 }],
    [
      "a turn, with the rounding it leaves",
      { ...shape, width: 466.67 },
      { rotation: 45, scaleX: 0.9999999999, scaleY: 1.0000000001 },
      { rotation: 45 },
    ],
    // Konva measures a curved text's path, not the layer's width.
    ["a curved text's move", curved, { x: 130, width: 0 }, { x: 130 }],
    ["a curved text's turn", curved, { rotation: 90, width: 116 }, { rotation: 90 }],
    [
      "a curved text's resize",
      curved,
      { scaleX: 1.5, scaleY: 1.5, width: 116 },
      { width: 450, fontSize: 72 },
    ],
  ])("%s", (_name, layer, drawn, changes) => {
    expect(changesOf(layer, layer, { ...still(layer), ...drawn })).toEqual({
      ...AT,
      rotation: 0,
      ...changes,
    });
  });

  it("gives a copy one scale, never a size", () => {
    const drawn = { ...AT, rotation: 15, scaleX: 0.75049, scaleY: 0.75049, width: 0 };
    expect(changesOf(copy, group, drawn)).toEqual({ ...AT, rotation: 15, scale: 0.75 });
  });

  it("leaves a copy's scale alone when it only moved", () => {
    const drawn = { x: 130, y: 200, rotation: 15, scaleX: 0.5, scaleY: 0.5, width: 0 };
    expect(changesOf(copy, group, drawn)).toEqual({ x: 130, y: 200, rotation: 15 });
  });

  it.each<[string, Element, string[]]>([
    ["x", shape, ["y", "rotation", "width", "height"]],
    ["y", shape, ["x", "rotation", "width", "height"]],
    ["rotation", shape, ["x", "y", "width", "height"]],
    ["width", shape, ["x", "y", "rotation", "height"]],
    ["height", shape, ["x", "y", "rotation", "width"]],
    ["fontSize", text, ["x", "y", "rotation", "width"]],
    ["width", curved, ["x", "y", "rotation", "fontSize"]],
  ])("leaves %s alone when it follows a reference", (key, layer, changed) => {
    const bound = { ...layer, [key]: BOUND };
    const drawn = { x: 1, y: 2, rotation: 3, scaleX: 2, scaleY: 2, width: 300 };
    expect(Object.keys(changesOf(bound, layer, drawn)).sort()).toEqual([...changed].sort());
  });
});

describe("aligning a selection", () => {
  const layers = [text, { ...shape, x: 300, y: 500 }, { ...copy, x: 150, y: 250 }];

  it("puts every centre halfway between the outermost two", () => {
    expect(aligned(layers, "x")).toEqual({ text: { x: 200 }, shape: { x: 200 }, copy: { x: 200 } });
    expect(aligned(layers, "y")).toEqual({ text: { y: 350 }, shape: { y: 350 }, copy: { y: 350 } });
  });

  it("lines the others up with the locked ones, which stay", () => {
    const [first, ...others] = layers;
    const held = { ...first, locked: true } as Layer;
    expect(aligned([held, ...others], "x")).toEqual({ shape: { x: 100 }, copy: { x: 100 } });
  });

  it("is refused only along the axis where a layer follows a reference", () => {
    const bound = [...layers, { ...image, x: BOUND } as Element];
    expect(aligned(bound, "x")).toBeNull();
    expect(aligned(bound, "y")).not.toBeNull();
  });
});

const MOCKUP: Surface = {
  size: { width: 2048, height: 2048 },
  visible: { x: 1000, y: 400, width: 500, height: 300 },
  component: false,
};
// Two ninths of the 900 px at which a part is as big as a layer.
const PART: Surface = {
  size: { width: 400, height: 200 },
  visible: { x: 0, y: 0, width: 400, height: 200 },
  component: true,
};
const WIDE = { width: 200, height: 100 };
const badge: Component = {
  id: "badge",
  name: "Badge",
  size: [800, 400],
  variables: [],
  elements: [],
};

describe("placing a new layer", () => {
  type Make = (on: ReturnType<typeof newLayersOn>) => Layer;
  const start = { x: 30, y: 40 };
  it.each<[string, Make, Partial<Layer>, Partial<Layer>]>([
    [
      "the dock's text",
      (on) => on.plainText(),
      { text: "Your text", x: 1250, y: 550, fontSize: 110, width: 900 },
      { text: "Your text", x: 200, y: 100, fontSize: 60, width: 400 },
    ],
    [
      "a text put where the seller clicked",
      (on) => on.plainText(start),
      { ...start, fontSize: 110 },
      { ...start, fontSize: 60 },
    ],
    [
      "a text style",
      (on) => on.styledText({ text: "BIG NEWS", fontSize: 150, letterSpacing: 9 }),
      { text: "BIG NEWS", x: 1250, y: 550, fontSize: 150, width: 900, letterSpacing: 9 },
      { text: "BIG NEWS", x: 200, y: 100, fontSize: 33, width: 200, letterSpacing: 2 },
    ],
    [
      "a picture",
      (on) => on.image("photo.png", WIDE),
      { src: "photo.png", x: 1250, y: 550, width: 700, height: 350 },
      { src: "photo.png", x: 200, y: 100, width: 156, height: 78 },
    ],
    [
      "a sticker",
      (on) => on.sticker("sticker:heart", { width: 1024, height: 1024 }),
      { src: "sticker:heart", x: 1250, y: 550, width: 360, height: 360 },
      { src: "sticker:heart", x: 200, y: 100, width: 80, height: 80 },
    ],
    [
      "a wide sticker",
      (on) => on.sticker("stickers/arrow.png", WIDE),
      { src: "stickers/arrow.png", x: 1250, y: 550, width: 360, height: 180 },
      { src: "stickers/arrow.png", x: 200, y: 100, width: 80, height: 40 },
    ],
    [
      "a clicked shape",
      (on) => on.shape("ellipse", start, null),
      { shape: "ellipse", ...start, width: 500, height: 500 },
      { shape: "ellipse", ...start, width: 111, height: 111 },
    ],
    [
      "a shape drawn too narrow to be meant",
      (on) => on.shape("rect", start, { ...start, width: 4, height: 90 }),
      { ...start, width: 500, height: 320 },
      { ...start, width: 111, height: 71 },
    ],
    [
      "a drawn shape, at the size drawn",
      (on) => on.shape("star", start, { ...start, width: 100.4, height: 60 }),
      { shape: "star", x: 80.2, y: 70, width: 100, height: 60 },
      { shape: "star", x: 80.2, y: 70, width: 100, height: 60 },
    ],
    [
      "a shape drawn flat",
      (on) => on.shape("rect", start, { ...start, width: 100, height: 0 }),
      { x: 80, y: 40, width: 100, height: 8 },
      { x: 80, y: 40, width: 100, height: 8 },
    ],
    [
      "a level line",
      (on) => on.shape("line", start, { ...start, width: 200, height: 0 }),
      { shape: "line", x: 130, y: 40, width: 200, height: 24 },
      { shape: "line", x: 130, y: 40, width: 200, height: 24 },
    ],
  ])("%s", (_name, make, onMockup, onPart) => {
    expect(make(newLayersOn(MOCKUP))).toMatchObject(onMockup);
    expect(make(newLayersOn(PART))).toMatchObject(onPart);
  });

  it("keeps a layer's size on a component's canvas as big as a picture's", () => {
    const large = newLayersOn({ ...PART, size: { width: 1200, height: 900 } });
    expect(large.sticker("sticker:heart", { width: 9, height: 9 })).toMatchObject({
      width: 360,
      height: 360,
    });
  });

  it.each<[string, [number, number], number]>([
    ["shrunk to a third of the picture", [800, 400], 0.82],
    ["never enlarged", [160, 160], 1],
  ])("a component copy, towards the bottom right, %s", (_name, size, scale) => {
    expect(newLayersOn(MOCKUP).copy({ ...badge, size })).toMatchObject({
      type: "component",
      component: "badge",
      x: 1360,
      y: 616,
      scale,
    });
  });
});
