import type { LayerEditor, Tool } from "./store";

export type Command =
  | "delete"
  | "copy"
  | "paste"
  | "duplicate"
  | "undo"
  | "redo"
  | "group"
  | "ungroup"
  | "deselect"
  | `${Tool}-tool`;

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  t: "text",
  i: "image",
  s: "sticker",
  r: "shape",
  l: "component",
};

const WITH_MOD: Record<string, Command> = {
  c: "copy",
  v: "paste",
  d: "duplicate",
  z: "undo",
  g: "group",
};
const WITH_MOD_SHIFT: Record<string, Command> = { z: "redo", g: "ungroup" };

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

/** The canvas's keyboard, outside text fields. */
export function commandFor(event: KeyboardEvent): Command | null {
  if (typing(event.target)) return null;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    return (event.shiftKey ? WITH_MOD_SHIFT : WITH_MOD)[key] ?? null;
  }
  if (event.altKey) return null;
  if (key === "delete" || key === "backspace") return "delete";
  if (key === "escape") return "deselect";
  const tool = !event.shiftKey && TOOL_KEYS[key];
  if (tool) return `${tool}-tool`;
  return null;
}

export function run(editor: LayerEditor, command: Command): void {
  if (command.endsWith("-tool")) return editor.setTool(command.slice(0, -5) as Tool);
  switch (command) {
    case "delete":
      return editor.remove();
    case "copy":
      return editor.copy();
    case "paste":
      return editor.paste();
    case "duplicate":
      return editor.duplicate();
    case "undo":
      return editor.undo();
    case "redo":
      return editor.redo();
    case "group":
      return editor.group();
    case "ungroup":
      return editor.ungroup();
    case "deselect":
      return editor.select([]);
  }
}
