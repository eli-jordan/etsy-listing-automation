import { useEffect, useState } from "react";
import type { MessagePreview as Filled } from "../../../api/listingMessages";

const DEBOUNCE_MS = 250;

export type Shown =
  { kind: "filled"; filled: Filled } | { kind: "refused"; message: string } | null;

/** `text` filled by the server once it stops changing, or the reason the server refused it. A
 * new `fill`, or a new `refresh` for anything else the server fills from, fills it again. */
export function useFilled(
  fill: (text: string) => Promise<Filled>,
  text: string,
  refresh?: unknown,
): Shown {
  const [shown, setShown] = useState<Shown>(null);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      fill(text).then(
        (filled) => live && setShown({ kind: "filled", filled }),
        (error: unknown) =>
          live &&
          setShown({
            kind: "refused",
            message: error instanceof Error ? error.message : String(error),
          }),
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [fill, text, refresh]);
  return shown;
}
