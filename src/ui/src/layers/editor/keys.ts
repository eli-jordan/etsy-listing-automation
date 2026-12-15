import { useEffect } from "react";
import type { LayerEditor, Tool } from "./store";

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  t: "text",
  i: "image",
  s: "sticker",
  r: "shape",
  l: "component",
};

type Action = "copy" | "paste" | "duplicate" | "undo" | "redo" | "group" | "ungroup";

const WITH_MOD: Record<string, Action> = {
  c: "copy",
  v: "paste",
  d: "duplicate",
  z: "undo",
  g: "group",
};
const WITH_MOD_SHIFT: Record<string, Action> = { z: "redo", g: "ungroup" };

const UNTYPED = "[type=range], [type=checkbox], [type=color]";

function typing(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      (target.matches("input, textarea, select") && !target.matches(UNTYPED)))
  );
}

/** Whether a key pressed on `target` works that control itself. */
export function onControl(target: EventTarget | null): boolean {
  return (
    typing(target) ||
    (target instanceof HTMLElement && target.matches("button, input, a[href], summary"))
  );
}

function actionFor(editor: LayerEditor, event: KeyboardEvent): (() => void) | undefined {
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    const action = (event.shiftKey ? WITH_MOD_SHIFT : WITH_MOD)[key];
    return action && editor[action];
  }
  if (event.altKey) return undefined;
  if (key === "delete" || key === "backspace") return editor.remove;
  const tool = TOOL_KEYS[key];
  return tool && !event.shiftKey ? () => editor.setTool(tool) : undefined;
}

/** The canvas's keyboard, outside text fields. Escape is left to the dialog, which deselects
 * first, then closes. */
export function pressKey(editor: LayerEditor, event: KeyboardEvent): void {
  const action = typing(event.target) ? undefined : actionFor(editor, event);
  if (!action) return;
  event.preventDefault();
  action();
}

export function useEditorKeys(editor: LayerEditor): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => pressKey(editor, event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);
}
