import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { ReviewImage } from "../../api/batches";
import type { Arranged } from "./images";

/** Which image is at the left: the first one, `?image=`'s when the address names it, or the one
 * the seller chose. A choice is for the listing it was made on. */
export function useLook(
  row: string,
  { first, shown }: Arranged,
): {
  now: ReviewImage | undefined;
  /** It isn't the first one. */
  look: boolean;
  /** `null` for the first one. */
  lookAt: (id: string | null) => void;
  /** To the next image or the one before, round the ends. */
  step: (by: 1 | -1) => void;
} {
  const asked = useSearchParams()[0].get("image");
  const [chosen, setChosen] = useState<{ row: string; id: string | null } | null>(null);
  const id = chosen?.row === row ? chosen.id : asked;
  const now = shown.find((image) => image.id === id) ?? first;
  const lookAt = (next: string | null) => setChosen({ row, id: next });
  return {
    now,
    look: now !== first,
    lookAt,
    step: (by) => {
      if (now === undefined) return;
      const next = shown[(shown.indexOf(now) + by + shown.length) % shown.length];
      if (next) lookAt(next.id);
    },
  };
}
