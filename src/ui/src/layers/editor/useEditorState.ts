import { useSyncExternalStore } from "react";
import type { EditorState, LayerEditor } from "./store";

/** The editor's state, or `null` until it has loaded. */
export function useEditorState(editor: LayerEditor | null): EditorState | null {
  return useSyncExternalStore(
    (listener) => editor?.subscribe(listener) ?? (() => undefined),
    () => editor?.snapshot() ?? null,
  );
}
