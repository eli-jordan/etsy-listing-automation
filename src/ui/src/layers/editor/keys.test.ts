import { describe, expect, it } from "vitest";
import { type Command, commandFor, run } from "./keys";
import { LayerEditor } from "./store";
import type { Layer } from "../core/types";

const press = (key: string, mods: Partial<KeyboardEventInit> = {}) =>
  commandFor(new KeyboardEvent("keydown", { key, ...mods }));

describe("the canvas keys (interactions.md, Canvas)", () => {
  it.each<[string, Partial<KeyboardEventInit>, Command]>([
    ["Delete", {}, "delete"],
    ["Backspace", {}, "delete"],
    ["c", { ctrlKey: true }, "copy"],
    ["v", { ctrlKey: true }, "paste"],
    ["d", { ctrlKey: true }, "duplicate"],
    ["z", { ctrlKey: true }, "undo"],
    ["Z", { ctrlKey: true, shiftKey: true }, "redo"],
    ["z", { metaKey: true, shiftKey: true }, "redo"],
    ["g", { ctrlKey: true }, "group"],
    ["G", { ctrlKey: true, shiftKey: true }, "ungroup"],
    ["Escape", {}, "deselect"],
    ["v", {}, "select-tool"],
    ["t", {}, "text-tool"],
    ["i", {}, "image-tool"],
    ["s", {}, "sticker-tool"],
    ["r", {}, "shape-tool"],
    ["l", {}, "component-tool"],
  ])("%s %j is %s", (key, mods, command) => {
    expect(press(key, mods)).toBe(command);
  });

  it("leaves a key typed into a field alone", () => {
    const input = document.body.appendChild(document.createElement("input"));
    const event = new KeyboardEvent("keydown", { key: "Delete", bubbles: true });
    let command: Command | null = "undo";
    input.addEventListener("keydown", (e) => (command = commandFor(e)));
    input.dispatchEvent(event);
    expect(command).toBeNull();
    input.remove();
  });

  it("runs each command on the editor", () => {
    const layers: Layer[] = [
      { id: "a", type: "text", text: "A", x: 1, y: 1 },
      { id: "b", type: "text", text: "B", x: 2, y: 2 },
    ];
    const editor = new LayerEditor(
      { layers, version: "v1" },
      { save: () => new Promise(() => {}), load: () => new Promise(() => {}) },
    );
    const ids = () => editor.snapshot().layers.map((l) => l.id);
    editor.select(["a"]);

    run(editor, "delete");
    expect(ids()).toEqual(["b"]);
    run(editor, "undo");
    expect(ids()).toEqual(["a", "b"]);
    run(editor, "redo");
    expect(ids()).toEqual(["b"]);
    run(editor, "undo");
    editor.select(["a", "b"]);
    run(editor, "group");
    expect(editor.snapshot().layers[0]?.groupId).toBeDefined();
    run(editor, "ungroup");
    expect(editor.snapshot().layers[0]?.groupId).toBeUndefined();
    run(editor, "deselect");
    expect(editor.snapshot().selection).toEqual([]);
    editor.select(["a"]);
    run(editor, "image-tool");
    expect(editor.snapshot()).toMatchObject({ tool: "image", selection: [] });
    run(editor, "select-tool");
    expect(editor.snapshot().tool).toBe("select");
  });
});
