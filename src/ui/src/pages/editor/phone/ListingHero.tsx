import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { useMemo, useRef, useState } from "react";
import { Lightbox, type LightboxItem } from "../../../components/Lightbox";
import { MutedClip } from "../../../components/MutedClip";
import { usePager } from "../../../phone/usePager";
import { landingIndex, type SlideshowEdit, useSlideshowEntry } from "./slideshow";

const PILL =
  "absolute right-3 bottom-10 flex items-center gap-1 rounded-pill px-[10px] py-[4px] text-sm font-semibold text-bg [background:rgb(32_30_29/55%)]";

/**
 * The listing's gallery across the top of its phone page (plan P4): one picture at a time, swiped
 * sideways through `usePager`, with dots and an "n/N" pill. A tap opens the app's Lightbox at
 * that picture, and the hero shows wherever the Lightbox was left.
 *
 * The Lightbox is a history entry (`useSlideshowEntry`), and with `edit` it has Edit, whose page
 * comes back to it on the picture it edited (plan P8).
 */
export function ListingHero({
  items,
  edit,
}: {
  items: LightboxItem[];
  edit: SlideshowEdit | undefined;
}) {
  const slideshow = useSlideshowEntry();
  const landing = slideshow.open ? edit?.landing : undefined;
  const [current, setCurrent] = useState(() =>
    landing === undefined ? 0 : landingIndex(items, landing),
  );
  const [actualSize, setActualSize] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const moves = useRef<HTMLButtonElement>(null);
  const count = items.length;
  const at = Math.min(current, count - 1);
  const positions = useMemo(() => items.map((_, index) => index), [items]);
  // Held still under the slideshow, which shares its picture: it changes without sliding.
  usePager(zone, {
    items: positions,
    current: at,
    onPick: setCurrent,
    moves,
    enabled: !slideshow.open,
  });
  const item = items[at];
  if (item === undefined) return null;

  return (
    // The picture out of flow: its natural width would otherwise size the hero's grid track.
    <div ref={zone} className="relative size-full touch-pan-y overflow-hidden">
      <button
        ref={moves}
        type="button"
        className="absolute inset-0 block cursor-pointer p-0 [border:none] [background:none]"
        aria-label={`${item.label}, ${at + 1} of ${count}. Open the slideshow`}
        onClick={slideshow.show}
      >
        {item.kind === "video" ? (
          <MutedClip src={item.url} label={item.label} />
        ) : (
          <img className="size-full object-cover" src={item.url} alt="" />
        )}
      </button>
      {count > 1 && (
        <span
          className="absolute bottom-11 left-1/2 flex -translate-x-1/2 gap-[6px]"
          aria-hidden="true"
        >
          {items.map((dot, index) => (
            <span
              key={dot.id}
              className={`size-[6px] rounded-pill ${index === at ? "bg-bg" : "bg-[rgb(255_255_255/50%)]"}`}
            />
          ))}
        </span>
      )}
      <span className={PILL} aria-hidden="true">
        <MagnifyingGlassPlusIcon weight="bold" />
        {`${at + 1}/${count}`}
      </span>
      {slideshow.open && (
        <Lightbox
          items={items}
          index={at}
          actualSize={actualSize}
          onActualSizeChange={setActualSize}
          onIndexChange={setCurrent}
          onClose={slideshow.hide}
          {...(edit === undefined ? {} : { onEdit: edit.onEdit })}
        />
      )}
    </div>
  );
}
