import { type RefObject, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { writeIn } from "./useWords";

/** Where the focus is as a listing opens: on `page`, so Tab begins at the header with nothing
 * ringed, or in the field the address asks for. */
export function useOpening(page: RefObject<HTMLElement | null>, row: string): void {
  const write = useSearchParams()[0].get("write");
  useEffect(() => page.current?.focus({ preventScroll: true }), [page, row]);
  useEffect(() => {
    if (write === "title" || write === "lead") writeIn(write);
  }, [write, row]);
}
