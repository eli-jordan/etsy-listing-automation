import type { ReviewImage } from "../../api/batches";

type PrintSpot = NonNullable<ReviewImage["print"]>;

/** How a photo stands in its place: cut to fill a square, whole in a square, or in a place of its
 * own shape. */
export type Fit = "cover" | "contain" | "own";

/** A photo's width and height as shares of its place's. */
export interface Room {
  across: number;
  down: number;
}

/** Size, and the way from the middle in per cent of the place, as CSS's `translate` counts it. */
export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

/** The print's share of its place's width, close up: the collar and the shirt's sides still show
 * round it. */
const PRINT_FILLS = 52;
const CLOSEST = 2.1;

/** How near a print is brought. Half way in is for pictures that differ in the shirt's colour alone:
 * what is left to see on them is how the print reads. */
export type Near = "close" | "half";
const NEAR: Record<Near, { fills: number; most: number }> = {
  close: { fills: PRINT_FILLS, most: CLOSEST },
  half: { fills: 45, most: 1.7 },
};

/** `shape`: the photo's width over its height. */
export function roomOf(shape: number, fit: Fit): Room {
  if (fit === "own") return { across: 1, down: 1 };
  const fillsAcross = fit === "cover" ? shape < 1 : shape >= 1;
  return fillsAcross ? { across: 1, down: 1 / shape } : { across: shape, down: 1 };
}

/** Brings the middle of the print to the middle of its place, as far as the photo's edge lets it. */
export function zoomTo(
  { x, y, width }: PrintSpot,
  { across, down }: Room,
  near: Near = "close",
): Zoom {
  const { fills, most: closest } = NEAR[near];
  const scale = Math.min(closest, Math.max(1, fills / (width * across)));
  const shift = (spot: number, share: number) => {
    const most = Math.max(0, (share * scale - 1) / 2);
    const wanted = (0.5 - spot / 100) * share * scale;
    return Math.min(most, Math.max(-most, wanted)) * 100;
  };
  return { scale, x: shift(x, across), y: shift(y, down) };
}

/** The longer edge of a picture, as the server makes it. */
const PIXELS = { tile: 360, editor: 900 };
const BLURRED = 1.3;

/** Whether a picture drawn that long, in CSS pixels, has too few of its own. */
export const needsLarger = (
  size: keyof typeof PIXELS,
  drawn: number,
  sharpness = window.devicePixelRatio,
) => drawn * sharpness > PIXELS[size] * BLURRED;
