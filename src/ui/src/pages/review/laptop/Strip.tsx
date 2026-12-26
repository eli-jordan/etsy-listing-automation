import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { ReviewListing } from "../../../api/batches";
import { ListingThumb } from "../parts/ListingThumb";

/** As many as get smaller pictures before the strip scrolls. */
const FEW = 12;

const FADES = {
  none: "",
  before: "[mask-image:linear-gradient(to_right,transparent,#000_56px)]",
  after: "[mask-image:linear-gradient(to_left,transparent,#000_56px)]",
  both: "[mask-image:linear-gradient(to_right,transparent,#000_56px,#000_calc(100%-56px),transparent)]",
} as const;

type Fade = keyof typeof FADES;

function fadeOf({ scrollLeft, clientWidth, scrollWidth }: HTMLElement): Fade {
  const before = scrollLeft > 2;
  const after = scrollLeft + clientWidth < scrollWidth - 2;
  if (before && after) return "both";
  if (before) return "before";
  return after ? "after" : "none";
}

/** The batch by its first images, in its order, with the one on screen ringed and, in a strip
 * too long for its place, in the middle. */
export const Strip = memo(function Strip({
  listings,
  at,
  onGo,
}: {
  listings: readonly ReviewListing[];
  at: number;
  onGo: (row: string) => void;
}) {
  const strip = useRef<HTMLElement>(null);
  const [fade, setFade] = useState<Fade>("none");
  const look = useCallback(() => strip.current && setFade(fadeOf(strip.current)), []);
  const few = listings.length <= FEW;

  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const centre = () => {
      const now = element.querySelector<HTMLElement>("[aria-current]");
      if (now) element.scrollLeft = now.offsetLeft - (element.clientWidth - now.offsetWidth) / 2;
      look();
    };
    centre();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(centre);
    watch.observe(element);
    return () => watch.disconnect();
  }, [at, look]);

  return (
    <nav
      ref={strip}
      aria-label="Listings in this batch"
      onScroll={look}
      className={`relative -m-[5px] flex min-w-0 flex-[0_1_auto] overflow-auto p-[5px] [scrollbar-width:none] ${few ? "gap-[7px] max-[1360px]:gap-[5px]" : "ml-[17px] gap-[8px]"} ${FADES[fade]}`}
    >
      {listings.map((listing, place) => (
        <ListingThumb
          key={listing.row}
          listing={listing}
          now={place === at}
          onGo={onGo}
          // A width, because a flex basis doesn't count in the strip's own width: a thumbnail
          // without its picture would be 0 px wide there, and the strip would grow as they come.
          className={few ? "w-[40px] min-w-[23px]" : "w-[40px] flex-none"}
          markClass={`border-bg text-[10px] ${few ? "w-[clamp(17px,55%,22px)]" : "w-[20px]"}`}
        />
      ))}
    </nav>
  );
});
