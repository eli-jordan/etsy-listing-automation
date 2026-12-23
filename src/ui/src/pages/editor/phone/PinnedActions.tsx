import type { ReactNode } from "react";

/** A round icon button pinned over a phone page, the size of `HeadMore`'s ⋯ (plan P5). Add a
 * fill: `PIN_GLASS`, or `PIN_ACCENT` for the page's next step. */
export const ROUND_PIN =
  "phone-pin glass-press inline-flex size-[40px] flex-none cursor-pointer items-center justify-center rounded-pill p-0 text-xl [border:none] disabled:cursor-default disabled:opacity-60";
export const PIN_GLASS = "glass-clear text-text";
export const PIN_ACCENT = "bg-accent text-[#fff] [box-shadow:0_2px_10px_rgb(32_30_29/22%)]";
/** The title in a bar of round pins: a section's name, or a screen's (`PinnedScreen`). */
export const BAR_TITLE = "m-0 min-w-0 flex-1 truncate font-body text-base font-semibold text-text";

/** The editor's round buttons left of ⋯, top right over the page: a listing's Mark reviewed and
 * Deploy, or a template's Start batch. On a section's screen `title` names the section in the
 * bar, between the pinned ‹ and the round buttons, cut short when long. */
export function PinnedActions({
  label = "Listing actions",
  title = null,
  children,
}: {
  label?: string;
  title?: string | null;
  children: ReactNode;
}) {
  const bar = title === null ? "" : "section-bar left-[calc(var(--phone-pin-left)+48px)]";
  return (
    <div
      className={`fixed top-(--phone-pin-top) right-[calc(var(--phone-pin-right)+48px)] z-[62] flex h-[40px] items-center gap-2 ${bar}`}
    >
      {title !== null && <h1 className={BAR_TITLE}>{title}</h1>}
      <div className="flex flex-none gap-2" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
