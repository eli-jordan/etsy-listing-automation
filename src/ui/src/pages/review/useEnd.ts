import { type MouseEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { ReviewImage, ReviewListing } from "../../api/batches";
import { cardOf } from "./reviewRules";
import type { SeenImages } from "./seenImages";
import type { Reviewing } from "./useReview";
import { useSettled } from "./useSettled";

/** What a card gets the focus by, and the box of what comes after the cards. */
export const CARD = "data-card";
export const AFTER = "data-after-cards";

/** Finds what gets the focus when a press took away what had it: the listing's own card, the one
 * now in its place, or what comes after the last one. */
function nextFocus(page: HTMLElement, { row, at }: { row: string; at: number }): HTMLElement {
  const cards = [...page.querySelectorAll<HTMLElement>(`[${CARD}]`)];
  const own = cards.find((card) => card.getAttribute(CARD) === row);
  const after = page.querySelector<HTMLElement>(`[${AFTER}] button:enabled`);
  return own ?? cards[at] ?? cards.at(-1) ?? after ?? page;
}

/** The last screen as it stands: which listings are held back and which are approved, the image that
 * is open large, and presses that don't reach what moved under them. */
export function useEnd({
  reviewing,
  batchUrl,
  page,
  seen,
  onGo,
}: {
  reviewing: Reviewing;
  batchUrl: string;
  /** Gets the focus when nothing else on it can. */
  page: RefObject<HTMLElement | null>;
  /** What was seen on a phone, where a listing's images aren't all on one screen. */
  seen?: SeenImages;
  onGo: (row: string) => void;
}) {
  const { listings } = reviewing.review;
  const left = listings.filter(({ reviewed }) => !reviewed);
  const ready = listings.filter(({ reviewed }) => reviewed);
  const [opened, setOpened] = useState<{ row: string; image: string } | null>(null);
  const openedOn = listings.find(({ row }) => row === opened?.row);
  const image = openedOn?.images.find(({ id }) => id === opened?.image);
  const large = openedOn && image ? { listing: openedOn, image } : null;

  const offers = left.map((listing) => {
    const { pictures, line, button } = cardOf(listing, "loaded", reviewing.unflaggedOn(listing));
    return [listing.row, ...pictures.map(({ state }) => state), line?.part, button?.does].join(" ");
  });
  const look = [...offers, `${ready.length} approved`, large && "large"].join();
  const { isSettled, once } = useSettled(look);

  const acted = useRef<{ row: string; at: number } | null>(null);
  useLayoutEffect(() => {
    if (acted.current === null || page.current === null) return;
    const now = document.activeElement;
    const isKept = now !== page.current && page.current.contains(now);
    if (!isKept) nextFocus(page.current, acted.current).focus();
    acted.current = null;
  }, [look, page]);

  return {
    reviewing,
    batchUrl,
    left,
    ready,
    large,
    /** It has images that haven't been on the screen, `here` being those on its card. */
    isUnseen: (listing: ReviewListing, here: readonly ReviewImage[]) =>
      seen !== undefined && !seen.hasAll(listing, here),
    /** `null` closes it. */
    onLarge: (listing: ReviewListing | null, { id }: Pick<ReviewImage, "id"> = { id: "" }) =>
      setOpened(listing && { row: listing.row, image: id }),
    isSettled,
    once,
    /** The same for what a card's button does, whose own place may be gone after it. */
    onceOn: ({ row }: ReviewListing, act: () => void) =>
      once(() => {
        acted.current = { row, at: left.findIndex((listing) => listing.row === row) };
        act();
      }),
    /** The same for a link. */
    onLink: (event: MouseEvent) => {
      if (!isSettled()) event.preventDefault();
    },
    onGo: (row: string) => once(() => onGo(row)),
  };
}

export type End = ReturnType<typeof useEnd>;
