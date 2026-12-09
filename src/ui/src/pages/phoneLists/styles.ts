/* The phone lists' looks, shared by Listings, Batches and the batch and staging cards. Only
   the phone renders this markup, so the utilities need no phone: variant. The m-* class
   names stay as hooks for tests and for `[.m-card_&]:` variants elsewhere. */

/** No grey flash on a tapped row. */
const TAP = "[-webkit-tap-highlight-color:transparent]";

/** A native list's press colour. */
const PRESS = "active:[background:color-mix(in_srgb,var(--color-text)_7%,transparent)]";

/** Full-bleed rows. The room under the last row is for the floating New button (56px and its
 * gap) and the small scroll back up that brings it back: with only the button's own height
 * there, the last row's ⋯ slid under it as soon as it reappeared. */
export const LIST =
  "m-list my-0 mx-[calc(-1*var(--space-3))] p-0 list-none border-t border-t-divider [&:has(~.m-fab)]:mb-[128px]";

export const ROW = "m-row flex flex-wrap items-stretch border-b border-b-divider";

/** The row's button or link: full width, not the global button's rounded box. */
export const ROW_MAIN = `m-row__main flex-1 min-w-0 flex items-center gap-3 min-h-[64px] py-[10px] px-3 [border:0] rounded-none [background:transparent] [color:inherit] [font:inherit] text-left no-underline cursor-pointer ${TAP} ${PRESS} [&_.listing-thumb]:size-[44px] [&>.tag]:flex-none`;

export const ROW_TEXT = "m-row__text flex-1 min-w-0 flex flex-col gap-[3px]";

/** At most two lines, broken at the name's own hyphens rather than inside a word. */
export const NAME = "m-row__name line-clamp-2 min-w-0 leading-[1.3]";

export const ROW_NAME = `${NAME} font-semibold text-base [overflow-wrap:break-word]`;

export const ROW_SUB =
  "m-row__sub flex items-center gap-[6px] min-w-0 text-sm leading-[1.35] text-ink-soft";

export const ROW_MORE = `m-row__more flex-none w-[48px] [border:0] [background:transparent] text-ink-soft text-lg leading-none cursor-pointer ${TAP} ${PRESS}`;

export const CARDS = "m-cards flex flex-col gap-2 m-0 p-0 list-none";

export const card = (muted: boolean) =>
  `m-card flex flex-col gap-2 p-3 border border-divider rounded-md bg-surface ${muted ? "opacity-70" : ""}`;

/** The card's thumbnail and name, a link when the card opens something. */
export const CARD_HEAD = `m-card__head flex items-center gap-2 min-h-[44px] m-[calc(-1*var(--space-2))] p-2 rounded-sm [color:inherit] no-underline ${TAP} [&_.listing-thumb]:size-[40px]`;

export const CARD_LINK = `${CARD_HEAD} ${PRESS}`;

/** A status filter that scrolls sideways, with room inside the scroller for each chip's 44px
 * hit area. Sideways it shares the search's row. */
export const CHIPS =
  "m-chips flex gap-2 w-[calc(100%+2*var(--space-3))] my-[-3px] mx-[calc(-1*var(--space-3))] py-[5px] px-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden phone-landscape:[.toolbar_&]:flex-[0_1_auto] phone-landscape:[.toolbar_&]:w-auto phone-landscape:[.toolbar_&]:min-w-0 phone-landscape:[.toolbar_&]:mx-0 phone-landscape:[.toolbar_&]:px-0";

/** A 36px pill with a 44px hit area (its ::after, inset from inside its border). */
export const chip = (on: boolean) =>
  `m-chip relative flex-none inline-flex items-center gap-[6px] min-h-[36px] py-0 px-[14px] border rounded-pill [font-family:inherit] leading-[inherit] text-md font-semibold whitespace-nowrap cursor-pointer after:absolute after:inset-y-[-5px] after:inset-x-[-1px] ${on ? "border-accent [background:var(--color-accent)] text-[#fff]" : "border-divider [background:transparent] [color:inherit]"}`;

/** The search over a list: the whole width on a phone, sharing its row with the chips sideways. */
export const TOOLBAR = "toolbar phone:mb-2 phone-landscape:flex-nowrap";

export const SEARCH =
  "input toolbar__search phone:w-full phone-landscape:flex-[1_1_200px] phone-landscape:w-auto phone-landscape:min-w-0";
