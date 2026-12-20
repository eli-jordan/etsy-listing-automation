import type { ButtonHTMLAttributes, ReactNode } from "react";

/** The ring on the colour a row of swatches has picked or is showing. */
const RING = "[box-shadow:inset_0_0_0_2px_var(--color-accent)]";
const BADGE = {
  accent: "text-white [background:var(--color-accent)]",
  muted: "bg-neutral-500 text-white",
} as const;

/**
 * One colour as a round swatch of its sampled shade, a 44px tap target: the phone's Variants
 * rail and an image's colour picker. `ringed` is the colour picked or shown, `dim` one not on
 * sale or not to be picked, and `badge` a small mark in the corner (a tick, a lock).
 */
export function ColourSwatch({
  shade,
  ringed,
  dim = false,
  badge,
  className = "",
  ...button
}: {
  /** The colour's swatch hex; an unknown one draws the divider's grey. */
  shade: string | undefined;
  ringed: boolean;
  dim?: boolean;
  badge?: { icon: ReactNode; tone: keyof typeof BADGE };
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return (
    <button
      type="button"
      {...button}
      className={`relative grid size-11 flex-none place-items-center rounded-[50%] disabled:cursor-default ${ringed ? RING : ""} ${className}`.trimEnd()}
    >
      <span
        className={`color-row__swatch size-[30px]${dim ? " opacity-45" : ""}`}
        style={{ background: shade ?? "var(--color-divider)" }}
        aria-hidden="true"
      />
      {badge !== undefined && (
        <span
          className={`absolute right-[3px] bottom-[3px] grid size-[15px] place-items-center rounded-[50%] text-[9px] [box-shadow:0_0_0_2px_var(--color-bg)] ${BADGE[badge.tone]}`}
          aria-hidden="true"
        >
          {badge.icon}
        </span>
      )}
    </button>
  );
}
