import { useCallback } from "react";

/** Less than this is no more than the room round the last card. */
const HARDLY = 12;

/** A ref for a column that scrolls, which gets `data-more` while there is more of it below. Its
 * only child holds everything in it. */
export const useMoreBelow = () =>
  useCallback((column: HTMLElement | null) => {
    if (column === null || typeof ResizeObserver === "undefined") return;
    const look = () => {
      const below = column.scrollHeight - column.clientHeight - column.scrollTop;
      column.toggleAttribute("data-more", below > HARDLY);
    };
    const watch = new ResizeObserver(look);
    watch.observe(column);
    if (column.firstElementChild) watch.observe(column.firstElementChild);
    column.addEventListener("scroll", look, { passive: true });
    return () => {
      watch.disconnect();
      column.removeEventListener("scroll", look);
    };
  }, []);
