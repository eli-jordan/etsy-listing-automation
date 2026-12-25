import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { onPageEntry } from "../../../phone/sheetHistory";
import { OVER_REVIEW } from "../../editor/wayBack";
import { flaggedClips, useHeldStills } from "../heldStills";
import { HeldCard } from "../parts/HeldCard";
import { LastNote } from "../parts/LastNote";
import { ReadyListings } from "../parts/ReadyListings";
import { headingOf } from "../reviewRules";
import type { SeenImages } from "../seenImages";
import { useEnd } from "../useEnd";
import { useLarge } from "../useLarge";
import { useMoreBelow } from "../useMoreBelow";
import type { Reviewing } from "../useReview";
import { useSend } from "../useSend";
import { COLUMN, NO_KEYS } from "./look";
import { OneImage } from "./OneImage";
import { PhoneHeader } from "./PhoneHeader";
import { PhoneSend } from "./PhoneSend";

const HELD = "[--held:min(42vw,250px)]";
const FADES = "data-more:[mask-image:linear-gradient(to_top,transparent,#000_22px)]";
/** Further than this the seller has gone on. */
const MOVED = 24;

/** After the last listing, on a phone: a card for each that is held back, and the approved ones
 * under them. */
export function PhoneLastScreen({
  reviewing,
  batchUrl,
  seen,
  onGo,
}: {
  reviewing: Reviewing;
  batchUrl: string;
  seen: SeenImages;
  onGo: (row: string) => void;
}) {
  const { label, listings, drafting } = reviewing.review;
  const { forgetLast } = reviewing;
  const navigate = useNavigate();
  const page = useRef<HTMLDivElement>(null);
  const end = useEnd({ reviewing, batchUrl, page, seen, onGo });
  const { left, ready } = end;
  const send = useSend(end);
  const image = useLarge(end);
  const fades = useMoreBelow();
  useHeldStills(left.flatMap(flaggedClips));
  useEffect(() => page.current?.focus({ preventScroll: true }), []);

  const isDone = left.length === 0;
  const across = isDone ? 3 : 4;
  const column = useMemo(() => Math.min(window.innerWidth, 600) - 32, []);
  const gap = isDone ? 12 : 10;
  const heading = headingOf(listings);
  return (
    <div
      ref={page}
      tabIndex={-1}
      className={`${COLUMN} ${NO_KEYS} flex min-h-0 flex-1 flex-col bg-bg text-text [outline:none]`}
    >
      <p role="status" className="sr-only">
        {heading}
      </p>
      <PhoneHeader batchUrl={batchUrl} title={label} />
      <div
        ref={fades}
        data-page
        onScroll={(event) => event.currentTarget.scrollTop > MOVED && forgetLast()}
        className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:none] ${FADES} ${HELD}`}
      >
        <div className="grid grid-cols-[minmax(0,1fr)] gap-[14px] px-[16px] pt-[6px] pb-[24px]">
          <div>
            <h2 className="m-0 text-[28px] leading-[1.15] [text-wrap:balance]">{heading}</h2>
            {drafting > 0 && (
              <p className="m-0 pt-[4px] text-md text-ink-muted">{drafting} still being drafted</p>
            )}
          </div>
          {left.map((listing) => (
            <HeldCard key={listing.row} listing={listing} end={end} />
          ))}
          {ready.length > 0 && (
            <ReadyListings
              listings={ready}
              side={(column - (across - 1) * gap) / across}
              signed={!isDone}
              onGo={end.onGo}
              className={
                isDone
                  ? "grid-cols-3 gap-x-[12px] gap-y-[14px]"
                  : "grid-cols-4 gap-x-[10px] gap-y-[12px]"
              }
            />
          )}
        </div>
      </div>
      <PhoneSend send={send}>
        <LastNote
          end={end}
          onGo={onGo}
          className="-my-[8px] justify-center text-sm empty:hidden [&_button]:min-h-[44px] [&_button]:px-[10px]"
        />
      </PhoneSend>
      {image && (
        <OneImage
          {...image}
          onEdit={(to) => {
            end.onLarge(null);
            onPageEntry(() => void navigate(to, { state: OVER_REVIEW }));
          }}
        />
      )}
    </div>
  );
}
