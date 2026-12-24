import type { CSSProperties } from "react";
import type { ReviewListing } from "../../../api/batches";
import { GAP, isLong, LONG_STEP, NAME, type Wall } from "../useWall";

/** A big monitor is further away. */
const FAR =
  "min-[1700px]:[--text-lg:24px] min-[1700px]:[--text-md:16.5px] min-[1700px]:[--text-sm:15px] min-[1700px]:[--text-xs:14px]";

/** The whole of a laptop screen. */
export const SCREEN = `relative flex min-h-0 flex-[1_0_640px] flex-col bg-bg text-text ${FAR}`;

/** The main button: one box and one corner, whatever it says and on every screen. */
export const BOX =
  "min-h-[52px] w-[clamp(224px,calc(var(--wall)*0.36),300px)] flex-none justify-center text-center";
/** Its look when it goes on without deciding anything. */
export const NEXT =
  "btn-secondary [border:1.5px_solid_var(--color-accent)] [background:var(--color-neutral-100)] text-accent-700 hover:[background:color-mix(in_srgb,var(--color-accent)_9%,var(--color-neutral-100))]!";

/** Its look while something else comes first. */
export const WAITS = "border-0 [background:var(--color-neutral-200)] text-ink-soft";

/** The batch's sizes as the custom properties the layout's classes read. */
export function styleOf(
  sizes: Wall,
  listing: Pick<ReviewListing, "title" | "lead"> = { title: "", lead: "" },
): CSSProperties {
  const step = isLong(listing) ? LONG_STEP : { title: 1, lead: 1 };
  const px = {
    "--head": sizes.head,
    "--foot": sizes.foot,
    "--edge": sizes.edge,
    "--picture": sizes.picture,
    "--between": sizes.between,
    "--wall": sizes.wall,
    "--colour": sizes.colour,
    "--gap": GAP,
    "--name": NAME,
    "--title": sizes.title * step.title,
    "--lead": sizes.lead * step.lead,
  };
  return Object.fromEntries([
    ...Object.entries(px).map(([name, size]) => [name, `${size}px`]),
    ["--photos-across", sizes.photosAcross],
    ["--colours-across", sizes.coloursAcross],
  ]);
}
