import type { ReactNode } from "react";

/** A round icon button pinned over a phone page, the size of `HeadMore`'s ⋯ (plan P5). Add a
 * fill: `PIN_GLASS`, or `PIN_ACCENT` for the page's next step. */
export const ROUND_PIN =
  "phone-pin glass-press inline-flex size-[40px] flex-none cursor-pointer items-center justify-center rounded-pill p-0 text-xl [border:none] disabled:cursor-default disabled:opacity-60";
export const PIN_GLASS = "glass-clear text-text";
export const PIN_ACCENT = "bg-accent text-bg [box-shadow:0_2px_10px_rgb(32_30_29/22%)]";

/** The editor's round buttons left of ⋯, top right over the page: a listing's Mark reviewed and
 * Deploy, or a template's Start batch. */
export function PinnedActions({
  label = "Listing actions",
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed top-(--phone-pin-top) right-[calc(var(--phone-pin-right)+48px)] z-[62] flex gap-2"
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}
