import type { ReactNode } from "react";

/** Under the pinned Back and ⋯, edge to edge: the page's top padding and sides given back. */
const BLEED =
  "mt-[calc(-64px-env(safe-area-inset-top,0px))] mx-[calc(-1*var(--space-3))] phone-landscape:mr-[calc(-1*var(--space-3)-env(safe-area-inset-right,0px))] phone-landscape:ml-[calc(-1*var(--space-3)-env(safe-area-inset-left,0px))]";

const HERO =
  "grid h-[calc(340px+env(safe-area-inset-top,0px))] overflow-hidden phone-landscape:h-[calc(60vh+env(safe-area-inset-top,0px))]";

const SHEET =
  "relative -mt-7 flex flex-col gap-[14px] rounded-t-[28px] bg-bg px-4 pt-[22px] pb-8 [box-shadow:0_-8px_24px_rgb(32_30_29/10%)]";

/** A panel's look alone, for a group that lays itself out: a list of rows with dividers. */
export const CARD =
  "rounded-[22px] [background:color-mix(in_srgb,#fff_45%,var(--color-bg))] [box-shadow:0_4px_18px_rgb(32_30_29/6%),inset_0_1px_0_rgb(255_255_255/70%)]";

/** A raised group of the sheet's controls (a batch's progress, an order's parts). */
export const PANEL = `flex flex-col gap-3 p-[14px] ${CARD}`;

/** A long text box on a phone grows with its text to about twelve lines, then scrolls inside
 * itself, rather than cutting the text off mid-line. The desktop keeps its fixed height. */
export const GROWS =
  "phone:[field-sizing:content] phone:max-h-[calc(12lh+16px)] phone:overflow-y-auto";

/** The small caps over a sheet's title or a panel's control. */
export const KICKER = "text-2xs font-bold tracking-[0.06em] text-ink-faint uppercase";

/** A detail page on a phone: a picture across the top (`hero`, shorter sideways; none, a short
 * band) and a sheet that overlaps its foot with the page itself. */
export function GlassDetail({
  hero,
  heroClassName = "",
  children,
}: {
  hero: ReactNode;
  heroClassName?: string;
  children: ReactNode;
}) {
  return (
    <div className={BLEED}>
      {hero === null ? (
        <div className={`h-[calc(120px+env(safe-area-inset-top,0px))] ${heroClassName}`} />
      ) : (
        <div className={`${HERO} ${heroClassName}`}>{hero}</div>
      )}
      <div className={SHEET}>{children}</div>
    </div>
  );
}
