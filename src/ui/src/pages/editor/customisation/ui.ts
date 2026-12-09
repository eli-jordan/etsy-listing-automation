/** The Customisation tab's own looks, shared by its sheet and samples dock (interactions,
 * *Customisation tab*). */

/** Grey help text under a field or beside a heading. */
export const HELP_TEXT = "text-[12.5px] leading-[1.45] text-ink-62";
export const HELP = `block ${HELP_TEXT}`;
export const LABEL = "mb-[6px] block text-[13px] font-semibold";
export const FIELD = "field m-0 [&>label]:font-semibold";
export const ERROR = "mx-0 mt-[6px] mb-0 text-[12.5px] text-danger";
export const VAR =
  "rounded-[4px] bg-accent-100 px-[5px] py-0 font-[ui-monospace,Consolas,monospace] text-[12px] text-accent-800";

/** A text button; add the font size it takes, `text-[length:inherit]` for its parent's. */
export const LINK =
  "inline-flex cursor-pointer items-center gap-[4px] [border:0] [background:none] p-0 font-[inherit] leading-[inherit] font-semibold [font-variant:inherit] whitespace-nowrap text-accent-700 hover:not-disabled:underline disabled:cursor-not-allowed disabled:opacity-40";

/** A dashed drop zone; add its padding. */
export const DROP =
  "flex w-full cursor-pointer flex-col items-center gap-[4px] rounded-md border-[1.5px] border-dashed border-ink-30 [background:var(--color-neutral-100)] text-center font-[inherit] text-[13px] leading-[inherit] [font-weight:inherit] text-inherit hover:not-disabled:border-accent disabled:cursor-not-allowed disabled:opacity-70 [&_span]:text-[12px] [&_span]:text-ink-60 [&_svg]:text-[26px] [&_svg]:text-accent";

/** A drop zone with a file dragged over it. */
export const OVER = "[outline:2px_dashed_var(--color-accent)] [outline-offset:2px]";
