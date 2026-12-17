import { createContext, useContext, useEffect } from "react";
import { afterPaint } from "./paint";
import { pageUsable } from "./start";

/** The address of the page on screen; none outside the shell. */
export const ShownPath = createContext<string | null>(null);

/** A page calls it with whether the thing it is for is on screen: its list, its editor, its
 * order. Pictures and secondary data don't count. The first time it is true is the page's
 * usable time. */
export function usePageUsable(usable: boolean): void {
  const path = useContext(ShownPath);
  useEffect(() => {
    if (!usable || path === null) return;
    return afterPaint(() => pageUsable(path));
  }, [usable, path]);
}
