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

const ARROWS: Record<string, [x: number, y: number]> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1],
};
const NUDGE = { one: 1, shift: 10 };
/** Controls and lists that arrows work themselves. */
const ARROWED = "[type=range], [type=radio], [role=menu] *, [role=listbox] *, .editor-picker *";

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

function nudging(editor: LayerEditor, event: KeyboardEvent, [x, y]: [x: number, y: number]) {
  const taken = event.target instanceof HTMLElement && event.target.matches(ARROWED);
  if (taken || event.defaultPrevented || editor.snapshot().selection.length === 0) return undefined;
  const by = event.shiftKey ? NUDGE.shift : NUDGE.one;
  return () => editor.nudge(x * by, y * by);
}

function actionFor(editor: LayerEditor, event: KeyboardEvent): (() => void) | undefined {
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    const action = (event.shiftKey ? WITH_MOD_SHIFT : WITH_MOD)[key];
    return action && editor[action];
  }
  if (event.altKey) return undefined;
  const arrow = ARROWS[key];
  if (arrow) return nudging(editor, event, arrow);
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
