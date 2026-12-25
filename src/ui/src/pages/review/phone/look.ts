import { RING_ON_PHOTO } from "../parts/buttons";

/** As wide as a phone, or a column of it in a wider window. */
export const COLUMN = "mx-auto w-full max-w-[600px]";

/** The keys are for whoever has them in front of them. */
export const NO_KEYS = "[&_:is(kbd,[data-keys])]:hidden";

/** The button at the foot: one box, whatever it says and on every screen. */
export const MAIN =
  "btn min-h-[52px] min-w-0 flex-1 justify-center gap-[9px] rounded-[14px] text-center text-[17px]";

/** Clear of the home bar, over what scrolls behind it. Over the keyboard it takes no more than it
 * needs: held sideways, that leaves little more than a line to write in. */
export const FOOT =
  "relative z-1 grid flex-none gap-[8px] px-[16px] pt-[8px] pb-[max(14px,env(safe-area-inset-bottom))] in-data-over-keyboard:pb-[8px] [background:var(--color-neutral-100)] [box-shadow:0_-4px_18px_rgb(64_35_16/8%)]";

/** What lies on the first image, without a colour. */
export const PILL = `${RING_ON_PHOTO} inline-flex min-h-[44px] items-center gap-[6px] rounded-pill border-0 px-[14px] py-[3px] whitespace-nowrap [box-shadow:0_1px_3px_rgb(32_30_29/14%)] [font:600_var(--text-md)/1.3_var(--font-body)]`;

/** Beside the button, and as high: the foot never grows, so nothing on the page is covered. */
const BESIDE = "grid max-w-[128px] min-h-[52px] flex-none content-center";
export const SAYS = `${BESIDE} pr-[4px] text-sm leading-[1.3] text-ink-muted [text-wrap:balance]`;
export const TAKES_BACK = `${BESIDE} cursor-pointer justify-items-start rounded-[14px] border-0 px-[14px] py-0 text-left whitespace-nowrap text-ink-muted [background:var(--color-neutral-200)] [font:400_var(--text-xs)/1.3_var(--font-body)]`;

/** A sheet in a window wider than a phone, where `phone/base.css` doesn't reach it. */
export const SHEET =
  "text-text min-[701px]:overflow-y-auto min-[701px]:[&_div:has(>h2)]:flex min-[701px]:[&_div:has(>h2)]:items-center min-[701px]:[&_div:has(>h2)]:justify-between min-[701px]:[&_h2]:m-0 min-[701px]:[&_h2]:text-lg min-[701px]:[&_h2+button]:min-h-[44px] min-[701px]:[&_h2+button]:cursor-pointer min-[701px]:[&_h2+button]:border-0 min-[701px]:[&_h2+button]:bg-transparent min-[701px]:[&_h2+button]:text-accent-700 min-[701px]:[&_h2+button]:[font:700_var(--text-base)/1.4_var(--font-body)]";
