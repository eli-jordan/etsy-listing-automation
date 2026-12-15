import { useEffect } from "react";
import { pressKey } from "./keys";
import type { LayerEditor } from "./store";

/** The canvas's keyboard while its dialog is open. */
export function useEditorKeys(editor: LayerEditor): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => pressKey(editor, event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);
}
