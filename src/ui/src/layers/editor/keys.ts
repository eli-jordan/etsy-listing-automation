import type { LayerEditor } from "./store";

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
  | "select-tool";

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

/** The canvas's keyboard (interactions.md, *Canvas*); nothing for a key typed into a field.
 * The add tools' single keys (T, I, S, R, L) arrive with their tools. */
export function commandFor(event: KeyboardEvent): Command | null {
  if (typing(event.target)) return null;
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    return (event.shiftKey ? WITH_MOD_SHIFT : WITH_MOD)[key] ?? null;
  }
  if (event.altKey) return null;
  if (key === "delete" || key === "backspace") return "delete";
  if (key === "escape") return "deselect";
  if (key === "v" && !event.shiftKey) return "select-tool";
  return null;
}

export function run(editor: LayerEditor, command: Command): void {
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
    case "select-tool":
      return undefined;
  }
}
