import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { ReviewListing } from "../../../api/batches";
import { EmptyThumb } from "../../../components/ui/EmptyState";
import { galleryPicture } from "../../../media";
import { words } from "../../../words";
import { arranged } from "../images";
import { usePicture } from "../parts/usePicture";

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

function Thumb({ url }: { url: string }) {
  const picture = usePicture(url);
  if (picture.failed) return <EmptyThumb className="size-full rounded-[8px]" />;
  return (
    <img
      key={picture.key}
      src={picture.src}
      alt=""
      draggable={false}
      decoding="sync"
      fetchPriority="low"
      onError={picture.onError}
    />
  );
}

function thumbUrl(listing: ReviewListing): string | null {
  const { first } = arranged(listing);
  // Only a clip is first when the gallery has nothing else, and it has no small picture.
  if (first === undefined || first.kind === "video") return null;
  return galleryPicture(listing, first.entry, { size: "tile" });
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
      className={`relative -m-[5px] flex min-w-0 flex-[0_1_auto] overflow-auto p-[5px] [scrollbar-width:none] ${few ? "gap-[7px] max-[1360px]:gap-[5px]" : "gap-[8px]"} ${FADES[fade]}`}
    >
      {listings.map((listing, place) => {
        const url = thumbUrl(listing);
        return (
          <button
            key={listing.row}
            type="button"
            title={words(listing.name)}
            aria-label={words(listing.name)}
            aria-current={place === at ? "true" : undefined}
            onClick={() => onGo(listing.row)}
            className={`relative aspect-square cursor-pointer rounded-[8px] border-0 bg-surface p-0 hover:[&>img]:opacity-100 [&>img]:block [&>img]:size-full [&>img]:rounded-[8px] [&>img]:object-cover aria-[current]:[outline:3px_solid_var(--color-accent)] aria-[current]:[outline-offset:2px] ${few ? "min-w-[23px] flex-[0_1_40px]" : "w-[40px] flex-none"} ${listing.reviewed && place !== at ? "[&>img]:opacity-72" : ""}`}
          >
            {url === null ? (
              <EmptyThumb className="size-full rounded-[8px]" />
            ) : (
              <Thumb url={url} />
            )}
          </button>
        );
      })}
    </nav>
  );
});
