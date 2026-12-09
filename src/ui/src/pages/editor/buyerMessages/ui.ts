/* The Buyer messages tab's layout, which the Orders page's Follow-up messages tab shares. */

export const MUTED = "text-md text-ink-soft";
export const LINK = "inline-flex items-center gap-[5px] text-md";
export const LIST = "m-0 grid list-none gap-[2px] rounded-lg bg-surface p-2";
/** The list beside the message, on a wide screen. */
export const SPLIT = "grid grid-cols-[300px_minmax(0,1fr)] [align-items:start] gap-4";
export const PANE =
  "grid [align-content:start] gap-3 rounded-lg bg-surface px-6 py-4 phone:px-4 phone:py-3";
export const SOURCE =
  "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 phone:grid-cols-[minmax(0,1fr)]";
export const SOURCE_LABEL = "text-md font-semibold text-ink-muted";
export const PREVIEW_ERROR = "m-0 text-sm text-danger";
/** The text beside its preview. */
export const EDITOR_SPLIT =
  "grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] gap-4 phone:grid-cols-[minmax(0,1fr)]";
export const EDITOR = "grid [align-content:start] gap-2";
export const EDITOR_TEXT = "input min-h-0 w-full resize-y bg-bg text-md leading-[1.55]";
export const EDITOR_FOOT = "flex flex-wrap items-center gap-3";
const FILE =
  "min-w-0 flex-[1_1_240px] overflow-hidden text-ellipsis whitespace-nowrap text-ink-faint";
export const FILE_PATH = `${FILE} font-mono text-xs`;
export const FILE_PLAIN = `${FILE} font-body text-sm`;
export const PREVIEW = "grid [align-content:start] gap-2";
export const PREVIEW_HEAD =
  "flex flex-wrap items-center justify-between gap-2 text-md font-semibold";
/** The tab's segmented controls: the text's own colour, and a hover on the options not on. */
export const SEG =
  "seg [&_.seg-opt]:whitespace-nowrap [&_.seg-opt]:text-inherit [&_.seg-opt--on]:text-bg [&_.seg-opt:not(.seg-opt--on):hover]:[background:color-mix(in_srgb,var(--color-text)_7%,transparent)]";
