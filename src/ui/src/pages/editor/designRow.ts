/* The design strip's looks (the editor's artwork selector, the template's preview design and
   the custom listing's design source). The design-row, design-select and design-strip class
   names stay as hooks for tests and for `[.design-strip_&]:` variants elsewhere. */

/** The selector block above the tabs, ruled off from them. */
export const SELECT = "design-select pb-3 mb-4 border-b border-b-divider";

export const ROW = "design-row flex items-center gap-2 p-[4px] rounded-md";

export const ROW_TEXT = "flex-1 min-w-0";

export const ROW_TITLE = "text-xs font-bold text-ink-muted";

export const ROW_NAME = "design-row__name font-bold text-md";

/** A quiet text button: Change, Choose. */
export const ROW_CHANGE =
  "p-0 [border:none] [background:transparent] font-body text-xs font-semibold text-accent-700 whitespace-nowrap cursor-pointer hover:underline";

/** The strip's card: the slots over a foot line, or the design source's summary. */
export const CARD =
  "design-strip__card flex border rounded-md bg-neutral-100 [transition:border-color_0.12s_ease]";

/** A text button in the strip's own colour, with a visible focus ring. */
export const LINK_BUTTON =
  "p-0 [border:none] [background:none] font-body font-semibold text-accent-700 cursor-pointer hover:underline focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-2";

/** A slot's border says what it is: dashed and amber when a colour you sell needs it and it is
 * empty, accent when its picker is open, dashed accent while a file is held over the strip, and
 * solid accent under the pointer. */
export function slotBorder({
  missing,
  open,
  target,
  over,
}: {
  missing: boolean;
  open: boolean;
  target: boolean;
  over: boolean;
}): string {
  const width = target ? "border-[1.5px]" : "border";
  const style = !over && (target || missing) ? "border-dashed" : "border-solid";
  let colour = "border-[transparent]";
  if (over || (open && !target)) colour = "border-accent";
  else if (target) colour = "border-[color-mix(in_srgb,var(--color-accent)_55%,transparent)]";
  else if (missing) colour = "border-warning";
  const fill = missing
    ? "[background:color-mix(in_srgb,var(--color-warning)_8%,var(--color-neutral-100))]"
    : "";
  return `${width} ${style} ${colour} ${fill}`;
}
