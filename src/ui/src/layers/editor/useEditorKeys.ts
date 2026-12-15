import { useEffect } from "react";
import { commandFor, run } from "./keys";
import type { LayerEditor } from "./store";

/** The canvas's keyboard while its dialog is open. Escape is left to the dialog, which
 * deselects first, then closes. */
export function useEditorKeys(editor: LayerEditor): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const command = commandFor(event);
      if (command === null || command === "deselect") return;
      event.preventDefault();
      run(editor, command);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);
}
