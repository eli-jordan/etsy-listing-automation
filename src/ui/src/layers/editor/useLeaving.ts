import { useCallback, useContext, useEffect, useRef } from "react";
import { LeavingPageContext } from "../../hooks/leavingPage";
import { useHeldLeaving } from "../../hooks/useHeldLeaving";
import type { LayerEditor } from "./store";

/** A box being typed in gives its text to the editor when it loses focus. */
function finishTyping() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * No edit is lost without the seller being told. Every way out of an editor that changes the
 * address (its Close, another image, Back, a link) waits for `LayerEditor.leave`, and closing or
 * reloading the page on unsaved edits asks first. Where the page under it holds a way out too, the
 * page saves after the editor.
 */
export function useLeaving(editor: LayerEditor | null) {
  const page = useContext(LeavingPageContext);
  useEffect(() => page?.takeOver(), [page]);
  const held = useRef(false);
  useHeldLeaving(
    (way) => {
      held.current = page?.holds(way) ?? false;
      if (editor === null || way.currentLocation.pathname === way.nextLocation.pathname)
        return held.current;
      finishTyping();
      return editor.unsaved || held.current;
    },
    useCallback(async () => {
      if (editor !== null && !(await editor.leave())) return false;
      return !held.current || page === null || page.leave();
    }, [editor, page]),
  );

  useEffect(() => {
    if (editor === null) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      finishTyping();
      if (!editor.unsaved) return;
      void editor.flush();
      event.preventDefault();
      // Chrome still wants the legacy property set to show the prompt.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void editor.flush();
    };
  }, [editor]);
}
