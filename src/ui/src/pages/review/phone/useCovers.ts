import { type RefObject, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { ReviewListing } from "../../../api/batches";
import type { Arranged } from "../images";
import { tileIn } from "./useWalk";

type Sheet = "batch" | "tags" | "setup";

type Cover =
  | { is: Sheet }
  /** `from`: the image it was opened at, or `null` by its address. */
  | { is: "image"; id: string; from: string | null };

/** What is open over a listing on a phone. It is for the listing it was opened on, so another one
 * uncovers the page. An image the address names is open from the start, but for the first one, which
 * is on the screen without that. */
export function useCovers(
  { row }: ReviewListing,
  { first, shown }: Arranged,
  page: RefObject<HTMLElement | null>,
) {
  const asked = useSearchParams()[0].get("image");
  const [state, setState] = useState<{ row: string; cover: Cover } | null>(() =>
    asked !== null && asked !== first?.id
      ? { row, cover: { is: "image", id: asked, from: null } }
      : null,
  );
  const cover = state?.row === row ? state.cover : null;
  const image = cover?.is === "image" ? shown.find(({ id }) => id === cover.id) : undefined;
  const open = (next: Cover | null) => setState(next && { row, cover: next });
  return {
    /** The one that is open large. */
    image,
    batch: cover?.is === "batch",
    tags: cover?.is === "tags",
    setup: cover?.is === "setup",
    covered: image !== undefined || (cover !== null && cover.is !== "image"),
    open: (is: Sheet) => open({ is }),
    enlarge: (id: string) => open({ is: "image", id, from: id }),
    /** To another image, by a swipe or the row. */
    lookAt: (id: string) =>
      setState((now) => (now?.cover.is === "image" ? { row, cover: { ...now.cover, id } } : now)),
    /** The page is where it was, or at the image that was looked at last. */
    close: () => {
      open(null);
      if (cover?.is === "image" && cover.id !== cover.from && page.current)
        tileIn(page.current, cover.id)?.scrollIntoView({ block: "nearest" });
    },
  };
}
