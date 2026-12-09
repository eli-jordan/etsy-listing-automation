// Class strings the order pages share.

/** How many orders need the seller, as a count on Orders. */
export const NAV_COUNT =
  "min-w-[20px] rounded-pill bg-accent px-[6px] py-0 text-center text-[11px] leading-[18px] font-bold text-bg";

/** A quiet link or link-like button; LINK in the accent, at the size most of them use. */
export const LINK_BASE =
  "inline-flex cursor-pointer items-center gap-[4px] p-0 font-[inherit] leading-[inherit] no-underline [border:0] [background:none] hover:underline";
export const LINK = `${LINK_BASE} text-[12.5px] font-semibold text-accent-700`;

/** The Next card: what the order needs now, above the timeline. The follow-ups' is a grid. */
const NEXT_BOX =
  "flex-none flex-col rounded-md border border-divider bg-neutral-100 px-4 py-3 [border-left:4px_solid_var(--color-accent)] phone:p-3";
export const NEXT = `flex gap-2 ${NEXT_BOX}`;
export const FOLLOW_UP_NEXT = `grid gap-3 ${NEXT_BOX}`;
export const NEXT_EYEBROW = "text-[10px] font-bold tracking-[0.09em] text-accent-700 uppercase";
export const NEXT_TITLE =
  "mx-0 mt-[2px] mb-[4px] font-heading text-[18px] leading-[1.2] [font-weight:var(--font-heading-weight)] [text-wrap:balance] phone-landscape:text-[16px]";
export const NEXT_BODY =
  "m-0 text-[13px] leading-[1.45] text-ink-78 [text-wrap:pretty] phone-landscape:text-[12.5px]";
/** Upright on a phone, the main button takes the row and the tools go under it. */
export const NEXT_ACTIONS =
  "flex flex-wrap gap-2 phone:items-center phone:gap-x-2 phone:gap-y-[4px] [.ox-column_&_.btn-primary]:basis-full [.ox-column_&_.btn-primary]:justify-center";
/** A done step's note, and a refused action's reason. */
export const DONE =
  "m-0 flex items-center gap-[6px] text-[13px] [color:var(--color-accent-2-700,var(--color-accent-2))]";
export const REFUSED = "m-0 text-[13px] text-danger";

/** The buyer's part under the design, ruled off. */
export const BUYER_WRAP = "pt-3 [border-top:1px_solid_var(--color-divider)]";

/** An image with its caption under it: the design, the mockup, an item bought. */
export const FIGURE = "m-0 flex min-w-0 flex-col gap-[6px]";
export const CAPTION = "text-[12.5px] leading-[1.4] text-ink-72";
export const WARN_ICON = "text-warning";
export const BUYER = "flex items-start gap-3";
/** The order's facts, each name over its value's column. */
export const FACTS =
  "m-0 grid grid-cols-[auto_1fr] gap-x-[12px] gap-y-[5px] text-[13px] [&_dd]:m-0 [&_dt]:text-ink-58";

/** Under a timeline message: its reading as a chip, what that did, and Not right?. */
export const READING_ROW =
  "mt-[6px] flex flex-wrap items-center gap-x-[8px] gap-y-[6px] text-[12.5px] [&_.btn]:px-[10px] [&_.btn]:py-[2px] [&_.btn]:text-[12.5px]";
export const READING_ACTION = "text-ink-75";
const CHIP_BASE =
  "ox-chip inline-flex items-center rounded-pill border px-[8px] py-[1px] text-[11.5px] font-semibold";
export const CHIP = {
  plain: `${CHIP_BASE} border-transparent`,
  changes: `${CHIP_BASE} border-accent-300 bg-accent-100 text-accent-800`,
  approval: `${CHIP_BASE} border-accent-2-300 bg-accent-2-100 [color:var(--color-accent-2-800,var(--color-text))]`,
  question: `${CHIP_BASE} border-transparent bg-[color-mix(in_srgb,var(--color-warning)_20%,transparent)] text-warning-ink`,
  note: `${CHIP_BASE} border-transparent bg-neutral-200 text-ink-80`,
};
/** A message as a speech bubble; the buyer's tinted. */
export const MESSAGE =
  "ox-tl__msg rounded-[4px_12px_12px_12px] border border-divider px-[12px] py-[8px] leading-[1.45] whitespace-pre-line [overflow-wrap:anywhere]";
export const BUYER_TINT = "bg-[color-mix(in_srgb,var(--color-accent)_9%,var(--color-neutral-100))]";

/** A tool the order's state locks, saying why. */
export const LOCKED = "m-0 rounded-sm bg-neutral-200 p-3 text-[13.5px]";

/** What the buyer said, quoted, with a caption under it. */
export const QUOTE = "m-0 grid gap-[4px]";
export const QUOTE_TEXT =
  "m-0 whitespace-pre-wrap pl-3 text-[15px] [border-left:3px_solid_var(--color-divider)]";
/** Quiet buttons under a Next card. */
export const QUIET = "-mt-1 flex flex-wrap items-center gap-1";
