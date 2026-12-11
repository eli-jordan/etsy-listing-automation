/* The phone lists' looks, shared by the Batches list and the staging cards. Only
   the phone renders this markup, so the utilities need no phone: variant. The m-* class
   names stay as hooks for tests and for `[.m-card_&]:` variants elsewhere. */

/** No grey flash on a tapped row. */
const TAP = "[-webkit-tap-highlight-color:transparent]";

/** A native list's press colour. */
const PRESS = "active:[background:color-mix(in_srgb,var(--color-text)_7%,transparent)]";

/** Full-bleed rows. */
export const LIST =
  "m-list my-0 mx-[calc(-1*var(--space-3))] p-0 list-none border-t border-t-divider";

export const ROW = "m-row flex flex-wrap items-stretch border-b border-b-divider";

/** The row's button or link: full width, not the global button's rounded box. */
export const ROW_MAIN = `m-row__main flex-1 min-w-0 flex items-center gap-3 min-h-[64px] py-[10px] px-3 [border:0] rounded-none [background:transparent] [color:inherit] [font:inherit] text-left no-underline cursor-pointer ${TAP} ${PRESS} [&_.listing-thumb]:size-[44px] [&>.tag]:flex-none`;

export const ROW_TEXT = "m-row__text flex-1 min-w-0 flex flex-col gap-[3px]";

/** At most two lines, broken at the name's own hyphens rather than inside a word. */
export const NAME = "m-row__name line-clamp-2 min-w-0 leading-[1.3]";

export const ROW_NAME = `${NAME} font-semibold text-base [overflow-wrap:break-word]`;

export const ROW_SUB =
  "m-row__sub flex items-center gap-[6px] min-w-0 text-sm leading-[1.35] text-ink-soft";

export const CARDS = "m-cards flex flex-col gap-2 m-0 p-0 list-none";

export const card = (muted: boolean) =>
  `m-card flex flex-col gap-2 p-3 border border-divider rounded-md bg-surface ${muted ? "opacity-70" : ""}`;

/** The card's thumbnail and name, a link when the card opens something. */
export const CARD_HEAD = `m-card__head flex items-center gap-2 min-h-[44px] m-[calc(-1*var(--space-2))] p-2 rounded-sm [color:inherit] no-underline ${TAP} [&_.listing-thumb]:size-[40px]`;
