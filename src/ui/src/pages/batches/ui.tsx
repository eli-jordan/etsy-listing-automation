import type { ComponentType, ReactNode } from "react";

/** Batch creation's shared looks: the Batches list, New batch, Staging, a batch's summary and
 * the listing templates. */

/** Controls in a line that wraps. */
export const ROW = "flex items-center gap-2 flex-wrap";

/** A 16px icon. */
export const ICON = "w-[16px] h-[16px] flex-none";

/** A small icon leading a button's label. */
export const BUTTON_ICON = "flex-none w-[12px] h-[12px] align-[-2px] mr-[4px]";

/** A quiet bordered button. */
export const QUIET =
  "font-body font-semibold text-sm leading-[1.2] py-[4px] px-[9px] border border-solid rounded-sm cursor-pointer whitespace-nowrap text-ink-muted [background:transparent] border-divider hover:not-disabled:text-text hover:not-disabled:[background:color-mix(in_srgb,var(--color-text)_8%,transparent)] hover:not-disabled:border-ink-40";

/** A quiet button in a settled state (Reviewed). */
export const QUIET_ON =
  "font-body font-semibold text-sm leading-[1.2] py-[4px] px-[9px] border border-solid rounded-sm cursor-pointer whitespace-nowrap text-accent-2-800 [background:var(--color-accent-2-100)] border-accent-2-300 hover:not-disabled:text-accent-2-900 hover:not-disabled:[background:var(--color-accent-2-200)] hover:not-disabled:border-accent-2-400";

/** An underlined text button in the accent ink. */
export const LINK =
  "[background:none] [border:0] p-0 [font:inherit] text-accent-700 cursor-pointer underline [text-underline-offset:2px] hover:text-accent-800";

/** A table cell's thumbnail and text. */
export const CELL = "flex items-center gap-[10px] min-w-0";

/** A cell's stacked lines. */
export const CELL_TEXT = "flex flex-col min-w-0";

/** The far-right cell of a row. Important, to beat `table.listings thead th`. */
export const END = "text-right! whitespace-nowrap";

/** A row that can't be opened. */
export const MUTED_ROW = "[&>td]:bg-ink-3";

export type Tone = "ok" | "info" | "warn" | "error";

export const OK_TEXT = "text-accent-2-700";

const TONES: Record<Tone, string> = {
  ok: OK_TEXT,
  info: "text-ink-muted",
  warn: "text-accent-800",
  error: "text-danger-700",
};

/** A check's verdict: an icon in the tone's ink, then its words. */
export function Status({
  tone,
  icon: Icon,
  className = "",
  children,
}: {
  tone: Tone;
  icon?: ComponentType<{ className?: string }>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-start gap-[6px] text-sm leading-[1.4] ${TONES[tone]} ${className}`}
    >
      {Icon && <Icon className="flex-none w-[15px] h-[15px] mt-[1px]" />}
      {children}
    </span>
  );
}

/** What a status says beyond its verdict, in the body ink. */
export const STATUS_TEXT = "text-text";

export type DotTone = "idle" | "ok" | "busy" | "warn" | "error";

const DOTS: Record<DotTone, string> = {
  idle: "bg-neutral-500",
  ok: "bg-accent-2",
  busy: "bg-accent",
  warn: "bg-warning",
  error: "bg-danger",
};

export function Dot({ tone, className = "" }: { tone: DotTone; className?: string }) {
  return <span className={`w-[8px] h-[8px] rounded-[99px] flex-none ${DOTS[tone]} ${className}`} />;
}

/** The strip of counts over a staging session or a batch. `bc-counts` is the tests' hook. */
export const COUNTS =
  "bc-counts flex items-center flex-wrap gap-x-4 gap-y-1 py-2 px-3 mb-3 border border-solid border-divider rounded-sm bg-neutral-100 text-md phone:gap-y-2 phone:[&_.btn]:min-h-[44px]";

/** One count in the strip. */
export const COUNT = "inline-flex items-center gap-[6px] [&_strong]:tabular-nums";

export function Count({
  dot,
  className = "",
  children,
}: {
  dot?: DotTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`${COUNT} ${className}`}>
      {dot && <Dot tone={dot} />}
      {children}
    </span>
  );
}
