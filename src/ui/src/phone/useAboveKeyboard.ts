import { type RefObject, useEffect } from "react";
import { pinchZoomed } from "./useSwipe";

/** What a browser's own bars take is less than this, and a keyboard more. */
const KEYBOARD_PX = 150;

/** Ends a page as high as the window at the top of the on-screen keyboard. The browser lays the
 * keyboard over the page and pushes the page up under it, so the page's foot would be out of
 * reach and a field near it out of sight. The page has `data-over-keyboard` meanwhile: the home bar
 * is under the keyboard then, though `env(safe-area-inset-bottom)` still has its height. */
export function useAboveKeyboard(page: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = page.current;
    if (!viewport || !element) return;
    const fit = () => {
      const covered = document.documentElement.clientHeight - viewport.height;
      const isUp = covered > KEYBOARD_PX && !pinchZoomed();
      element.style.maxHeight = isUp ? `${viewport.height}px` : "";
      element.style.transform = isUp ? `translateY(${viewport.offsetTop}px)` : "";
      element.toggleAttribute("data-over-keyboard", isUp);
      const field = document.activeElement;
      if (isUp && element.contains(field)) field?.scrollIntoView({ block: "nearest" });
    };
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, [page]);
}
