/** The Mockup Templates page's shared looks, for the calibrator and its Marigold renderer. */

/** The rail's group headings. */
export const HEADING = "eyebrow mx-0 mt-0 mb-1";

/** A panel's heading in the inspector. */
export const PANEL_HEADING = "eyebrow m-0";

/** A filter or preset pill: a button wearing `.tag`, with the interactive states `.tag` lacks.
 * The Marigold frame sets it a size smaller. Add `pill(on)` for its state. */
export const PILL =
  "tag cursor-pointer border px-[9px] py-[3px] font-body text-xs hover:[background:color-mix(in_srgb,var(--color-accent)_10%,transparent)] [.mg-frame_&]:text-2xs";

export function pill(on: boolean): string {
  return on
    ? "border-accent [background:var(--color-accent)] text-bg"
    : "border-divider [background:transparent]";
}

/** A count or caveat under the photo, in the accent so it reads against it. */
export const WARN = "px-3 py-2 text-xs text-accent-700";

/** An inspector panel. `realism` keeps the phone's larger range thumbs (phone/calibrator.css);
 * a phone makes its summaries, checkboxes and sliders finger-sized. */
export const REALISM =
  "realism flex flex-col gap-2 rounded-md border border-divider bg-surface p-3 phone:[&_input[type=checkbox]]:size-[24px] phone:[&_input[type=range]]:h-[36px] phone:[&_summary]:[display:list-item] phone:[&_summary]:min-h-[40px] phone:[&_summary]:px-0 phone:[&_summary]:py-[10px]";

/** A control and its readout on one line; the slider takes the room. */
export const ROW =
  "flex items-center gap-2 [&_input[type=range]]:min-w-0 [&_input[type=range]]:flex-1";

export const VALUE = "w-[3ch] text-right text-xs text-ink-soft";

/** What either end of a slider means. */
export const SCALE = "m-0 text-2xs text-ink-faint";
