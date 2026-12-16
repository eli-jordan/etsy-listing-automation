import { afterEach, expect, it } from "vitest";
import type { Layer } from "../core/types";
import { savedDocument } from "../../test/savedDocument";
import { pressKey } from "./keys";
import { LayerEditor } from "./store";

const layers: Layer[] = [
  { id: "a", type: "text", text: "A", x: 1, y: 1 },
  { id: "b", type: "text", text: "B", x: 2, y: 2 },
];
const input = document.body.appendChild(document.createElement("input"));
afterEach(() => input.blur());

function open() {
  const editor = new LayerEditor(savedDocument({ layers }));
  const press = (
    key: string,
    mods: KeyboardEventInit = {},
    target: EventTarget = document.body,
  ) => {
    const event = new KeyboardEvent("keydown", { key, cancelable: true, ...mods });
    target.addEventListener("keydown", (e) => pressKey(editor, e as KeyboardEvent), { once: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { editor, press, count: () => editor.snapshot().layers.length };
}
const ctrl = { ctrlKey: true };
const ctrlShift = { ctrlKey: true, shiftKey: true };

it("edits the layers with the canvas keys (interactions.md, Canvas)", () => {
  const { editor, press, count } = open();
  for (const key of ["Delete", "Backspace"]) {
    editor.select(["a"]);
    expect(press(key)).toBe(true);
    expect(count()).toBe(1);
    press("z", ctrl);
    expect(count()).toBe(2);
  }
  press("Z", { metaKey: true, shiftKey: true });
  expect(count()).toBe(1);
  press("z", ctrl);

  editor.select(["a", "b"]);
  press("g", ctrl);
  expect(editor.snapshot().layers[0]?.groupId).toBeDefined();
  press("G", ctrlShift);
  expect(editor.snapshot().layers[0]?.groupId).toBeUndefined();
  press("c", ctrl);
  press("v", ctrl);
  expect(count()).toBe(4);
  press("d", ctrl);
  expect(count()).toBe(6);
});

it("nudges the selection by a pixel, or ten with Shift, as one step while a key repeats", () => {
  const { editor, press } = open();
  expect(press("ArrowRight")).toBe(false);
  editor.select(["a", "b"]);
  for (let i = 0; i < 3; i++) expect(press("ArrowRight")).toBe(true);
  press("ArrowUp", { shiftKey: true });
  expect(editor.snapshot().layers).toMatchObject([
    { x: 4, y: -9 },
    { x: 5, y: -8 },
  ]);
  press("z", ctrl);
  expect(editor.snapshot().layers).toEqual(layers);
});

it("leaves arrows to a text field, a slider, an open list and the browser", () => {
  const { editor, press } = open();
  editor.select(["a"]);
  const slider = document.body.appendChild(document.createElement("input"));
  slider.type = "range";
  const list = document.body.appendChild(document.createElement("div"));
  list.setAttribute("role", "menu");
  const item = list.appendChild(document.createElement("button"));

  for (const target of [input, slider, item]) expect(press("ArrowLeft", {}, target)).toBe(false);
  expect(press("ArrowLeft", ctrl)).toBe(false);
  expect(press("ArrowLeft", { altKey: true })).toBe(false);
  expect(editor.snapshot().layers).toEqual(layers);
  slider.remove();
  list.remove();
});

it("has a key for each tool", () => {
  const { editor, press } = open();
  const tools = [..."tisrlv"].map((key) => press(key) && editor.snapshot().tool);
  expect(tools).toEqual(["text", "image", "sticker", "shape", "component", "select"]);
});

it.each(["range", "checkbox", "color"])("undoes from a %s input, which takes no typing", (type) => {
  const { editor, press } = open();
  editor.change({ a: { x: 50 } });
  const control = document.body.appendChild(document.createElement("input"));
  control.type = type;

  expect(press("z", ctrl, control)).toBe(true);

  expect(editor.snapshot().layers[0]?.x).toBe(1);
  control.remove();
});

it("leaves other keys, and a key typed into a field, alone", () => {
  const { editor, press, count } = open();
  editor.select(["a"]);
  expect(press("Delete", {}, input)).toBe(false);
  expect(press("Escape")).toBe(false);
  expect(press("t", { altKey: true })).toBe(false);
  expect(press("x", ctrl)).toBe(false);
  expect(count()).toBe(2);
  expect(editor.snapshot()).toMatchObject({ tool: "select", selection: ["a"] });
});
