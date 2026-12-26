import { type CSSProperties, useEffect, useRef } from "react";
import { flaggedClips, useHeldStills } from "../heldStills";
import { BackToBatch } from "../parts/BackToBatch";
import { HeldCard } from "../parts/HeldCard";
import { LargeView } from "../parts/LargeView";
import { LastNote } from "../parts/LastNote";
import { ReadyListings } from "../parts/ReadyListings";
import { headingOf } from "../reviewRules";
import { useEnd } from "../useEnd";
import { keepEnterFree, useKeys } from "../useKeys";
import { useLarge } from "../useLarge";
import { useMoreBelow } from "../useMoreBelow";
import type { Reviewing } from "../useReview";
import { useSend } from "../useSend";
import { READY_GAP, readyAcross, useWall } from "../useWall";
import { SCREEN, styleOf } from "./look";
import { Send } from "./Send";

/** The heading, and what is still being drafted under it. */
const HEAD = 62;
const DRAFTING = 24;

/** Two cards of one picture fit the window, one above the other. */
const HELD = "[--held:clamp(190px,calc((100vh-224px)/2-56px),320px)]";
/** As wide as a listing's columns, so the button is where the one on every listing was. */
const FOOT = "w-[calc(var(--picture)+var(--between)+var(--wall)+2*var(--edge))]";
/** Scrolls, with room for the shadows and the signs that stand out of it. */
const COLUMN = "-m-[6px] overflow-x-hidden overflow-y-auto p-[6px] [scrollbar-width:none]";
const FADES = "data-more:[mask-image:linear-gradient(to_top,transparent,#000_64px)]";

/** After the last listing: a card for each that is held back, where the first image was, and the
 * approved ones where the wall was. */
export function LastScreen({
  reviewing,
  batchUrl,
  onGo,
}: {
  reviewing: Reviewing;
  batchUrl: string;
  onGo: (row: string) => void;
}) {
  const { label, listings, drafting } = reviewing.review;
  const page = useRef<HTMLDivElement>(null);
  const { ref, sizes, room } = useWall(listings, false);
  const end = useEnd({ reviewing, batchUrl, page, onGo });
  const { left, ready, large } = end;
  const send = useSend(end);
  useKeys(large ? {} : { Enter: send.onEnter });
  const cards = useMoreBelow();
  const image = useLarge(end);
  useHeldStills(left.flatMap(flaggedClips));
  useEffect(() => page.current?.focus({ preventScroll: true }), []);

  const isDone = left.length === 0;
  const head = HEAD + (drafting > 0 ? DRAFTING : 0);
  const width = isDone ? room.width - 2 * sizes.edge : sizes.wall;
  const height = room.height - sizes.head - sizes.foot - head;
  const across = readyAcross(ready.length, { width, height });
  const heading = headingOf(listings);
  return (
    <div ref={ref} onMouseDown={keepEnterFree} style={styleOf(sizes)} className={SCREEN}>
      <div ref={page} tabIndex={-1} className="flex min-h-0 flex-1 flex-col [outline:none]">
        <p role="status" className="sr-only">
          {heading}
        </p>
        <header className="flex h-(--head) flex-none items-center gap-[16px] px-(--edge)">
          <BackToBatch url={batchUrl} />
          <h1 className="m-0 truncate text-lg leading-[1.15]">{label}</h1>
        </header>
        <div style={{ height: head }} className="flex-none px-(--edge)">
          <h2 title={heading} className="m-0 truncate text-[32px] leading-[46px]">
            {heading}
          </h2>
          {drafting > 0 && (
            <p className="m-0 text-md leading-[22px] text-ink-muted">
              {drafting} still being drafted
            </p>
          )}
        </div>
        <div
          className={`grid min-h-0 flex-1 gap-x-(--between) px-(--edge) ${isDone ? "" : "grid-cols-[var(--picture)_var(--wall)]"}`}
        >
          {!isDone && (
            <div ref={cards} className={`${COLUMN} ${FADES} ${HELD}`}>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-[16px]">
                {left.map((listing) => (
                  <HeldCard key={listing.row} listing={listing} end={end} />
                ))}
              </div>
            </div>
          )}
          <div style={{ "--across": across } as CSSProperties} className={COLUMN}>
            <ReadyListings
              listings={ready}
              side={(width - (across - 1) * READY_GAP) / across}
              signed={!isDone}
              onGo={end.onGo}
              className="grid-cols-[repeat(var(--across),minmax(0,1fr))] gap-[16px]"
            />
          </div>
        </div>
        <footer
          className={`flex h-(--foot) flex-none items-center gap-[16px] px-(--edge) text-md ${FOOT}`}
        >
          <LastNote end={end} onGo={onGo} className="flex-none" />
          <Send send={send} />
        </footer>
      </div>
      {image && <LargeView {...image} />}
    </div>
  );
}
