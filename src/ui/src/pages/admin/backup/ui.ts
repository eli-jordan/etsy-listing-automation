/** Class strings the Backup section's parts share. */

export const SUB = "block text-[12px] leading-[1.4] text-neutral-600";
export const RUNNING = "m-0 mt-2 flex items-center gap-[6px] text-[13px] text-neutral-700";
export const ERROR = "text-[12.5px] text-danger";
export const WARN_TINT = "bg-[color-mix(in_srgb,var(--color-warning)_18%,var(--color-bg))]";

/** A form's or panel's closing row; on a phone its note takes a line of its own. */
export const FOOT =
  "flex items-center justify-end gap-2 border-t border-t-divider pt-4 phone:flex-wrap";
export const FOOT_NOTE = "mr-auto max-w-[52ch] text-[13px] text-neutral-700 phone:basis-full";

/** A warning across the section; its text wraps rather than push its actions off the page. */
export const BANNER = "adm-warn mb-4 phone:flex-wrap";
export const BANNER_TEXT = "min-w-0 [overflow-wrap:anywhere]";
export const FIELD_LABEL = "grid [align-content:start] gap-[2px] text-[14px] font-semibold";
export const FIELD_CONTROL = "grid min-w-0 gap-2";
export const READONLY =
  "inline-flex min-h-[36px] items-center gap-2 text-[14px] phone:min-w-0 phone:items-start";
export const READONLY_ICON = "phone:mt-[3px] phone:flex-none";
export const NOTE = "flex gap-2 text-[13px] text-neutral-700";
export const NOTE_ICON = "mt-[1px] flex-none";

export const DIALOG_TITLE = "m-0 font-body text-[19px] font-semibold";
export const DIALOG_LEDE = "m-0 mt-[4px] text-[14px] text-neutral-700";
/** On a phone the buttons stack full width, the main one on top. */
export const DIALOG_FOOT =
  "flex justify-end gap-2 phone:flex-col-reverse phone:flex-wrap phone:items-stretch";
export const DIALOG_BUTTON = "phone:min-h-[46px] phone:w-full phone:justify-center";
export const FACTS =
  "m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-[6px] rounded-sm bg-surface px-4 py-3 text-[14px]";
export const FACT_TERM = "text-neutral-600";
export const FACT_DETAIL = "m-0 min-w-0 tabular-nums";
