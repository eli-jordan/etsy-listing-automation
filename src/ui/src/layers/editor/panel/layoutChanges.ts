import type { Component, Copy } from "../../core/types";
import type { LayerEditor } from "../store";

const SMALLEST = 8;

/** Changes a component copy's place, size and rotation, presses on one control one undo step;
 * `resize` keeps it at least a few pixels across. The desktop's Layout and a phone's Size and
 * Tilt share it. */
export function copyLayout(editor: LayerEditor, copy: Copy, [width, height]: Component["size"]) {
  const set = (change: Partial<Copy>) =>
    editor.change({ [copy.id]: change }, { merge: `${copy.id}.${Object.keys(change).join()}` });
  const resize = (next: number) =>
    set({ scale: Math.round(Math.max(SMALLEST / Math.max(width, height), next) * 1e6) / 1e6 });
  const rotate = (next: number) => set({ rotation: Math.min(180, Math.max(-180, next)) });
  return { set, resize, rotate };
}
