/** The deploy view's own looks, shared by the comparison and its drift rows. The comparison
 * grid itself (`dv-compare`, `dv-row`, `dv-cell`) stays in index.css: its sibling, `:has`
 * and stretched-hit-area rules are selectors utilities express badly. */

/** A field's label row: its eyebrow, and a mark or action at the far end. */
export const BLOCK_LABEL = "dv-block__label flex items-center justify-between gap-[8px]";

/** A word or paragraph this plan adds or removes, by `wordDiff` and `diffSegments` kind. A
 * whole paragraph (`dv-row--text`) pads it wider. */
export const DIFF: Record<"ins" | "del", string> = {
  ins: "dv-ins rounded-[2px] px-[2px] bg-[var(--dv-ins)] text-accent-2-800 no-underline [box-shadow:inset_0_-1px_0_var(--color-accent-2)] [.dv-row--text_&]:px-[4px]",
  del: "dv-del rounded-[2px] px-[2px] bg-[var(--dv-del)] text-danger-700 line-through [text-decoration-color:color-mix(in_srgb,var(--color-danger)_60%,transparent)] [.dv-row--text_&]:px-[4px]",
};

/** A text button in the accent ink; add its font size and weight. */
export const TEXT_BUTTON =
  "cursor-pointer p-0 [border:0] [background:none] font-[inherit] leading-[inherit] [font-variant:inherit] text-accent-700";

export const FOCUS_RING =
  "focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:[outline-offset:1px]";

export const MONO = "font-[ui-monospace,'Cascadia_Mono',Menlo,monospace]";
