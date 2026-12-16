import { useEffect } from "react";
import { useBlocker } from "react-router-dom";
import type { LayerEditor } from "./store";

/** A box being typed in gives its text to the editor when it loses focus. */
function finishTyping() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/**
 * No edit is lost without the seller being told. Every way out of an editor that changes the
 * address (its Close, another image, Back, a link) waits for `LayerEditor.leave`, and closing or
 * reloading the page on unsaved edits asks first.
 */
export function useLeaving(editor: LayerEditor | null) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (editor === null || currentLocation.pathname === nextLocation.pathname) return false;
    finishTyping();
    return editor.unsaved;
  });

  useEffect(() => {
    if (blocker.state !== "blocked" || editor === null) return;
    let latest = true;
    void editor.leave().then((may) => {
      if (!latest) return;
      if (may) blocker.proceed();
      else blocker.reset();
    });
    return () => {
      latest = false;
    };
  }, [blocker, editor]);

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
