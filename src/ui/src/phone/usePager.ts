import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { pose, prefersReducedMotion, springBack } from "./motion";
import type { SwipeDirection } from "./swipe";
import { useIsPhone } from "./usePhone";
import { useSwipe } from "./useSwipe";

export interface PagerOptions<T> {
  items: readonly T[];
  current: T;
  onPick: (item: T) => void;
  enabled?: boolean;
  /** The element that moves, when it is not `zone` itself. */
  moves?: RefObject<HTMLElement | null>;
  follow?: number;
  /** Hold each slide-in until the moving element's pictures can paint. An `<img>` whose `src`
   * changes keeps painting its old picture until the new one decodes, so without the wait the
   * old picture slides in and then turns into the new one. */
  waitForPictures?: boolean;
}

export interface Pager<T> {
  previous: T | null;
  next: T | null;
}

const OUT_MS = 110;
const IN_MS = 200;
/** How far an item travels out and in, as a share of its own width. */
const TRAVEL_PERCENT = 28;
const OPACITY_AT_FULL_TRAVEL = "0.2";
const RESIST_RATIO = 0.35;
const RESIST_MAX_PX = 80;
/** A picture that is slow or never loads still slides in after this long. */
const PICTURE_WAIT_MS = 1000;

/** Rubber-banding past an end, the way a native list resists being pulled
 * past its end. */
export function resist(distance: number): number {
  const sign = distance < 0 ? -1 : 1;
  return sign * Math.min(Math.abs(distance) * RESIST_RATIO, RESIST_MAX_PX);
}

function neighbour<T>(items: readonly T[], current: T, step: 1 | -1): T | null {
  const index = items.indexOf(current);
  return index < 0 ? null : (items[index + step] ?? null);
}

function slideIn(element: HTMLElement, fromRight: boolean) {
  pose(
    element,
    `translateX(${fromRight ? TRAVEL_PERCENT : -TRAVEL_PERCENT}%)`,
    "none",
    OPACITY_AT_FULL_TRAVEL,
  );
  // Reading layout commits the start position before the transition starts.
  element.getBoundingClientRect();
  pose(element, "", `transform ${IN_MS}ms ease-out, opacity ${IN_MS}ms ease-out`);
}

/** Settles once every picture in `element` has decoded, failed, or kept it waiting too long. */
function picturesPainted(element: HTMLElement): Promise<unknown> {
  const decoding = [...element.querySelectorAll("img")].map((img) =>
    typeof img.decode === "function" ? img.decode().catch(() => undefined) : undefined,
  );
  return Promise.race([
    Promise.all(decoding),
    new Promise((resolve) => window.setTimeout(resolve, PICTURE_WAIT_MS)),
  ]);
}

export function usePager<T>(
  zone: RefObject<HTMLElement | null>,
  options: PagerOptions<T>,
): Pager<T> {
  const { items, current, onPick, follow = 1, waitForPictures = false } = options;
  const isPhone = useIsPhone();
  const enabled = isPhone && (options.enabled ?? true);
  const moves = options.moves ?? zone;
  const previous = neighbour(items, current, -1);
  const next = neighbour(items, current, 1);
  const shown = useRef(current);
  const slidOutAwaitingPick = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  /** Counts slide-ins, so a picture decoding late slides in only the newest page. */
  const slides = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    const from = shown.current;
    shown.current = current;
    slidOutAwaitingPick.current = false;
    const element = moves.current;
    if (from === current || !enabled || element === null || prefersReducedMotion()) return;
    const fromRight = items.indexOf(current) >= items.indexOf(from);
    if (!waitForPictures) {
      slideIn(element, fromRight);
      return;
    }
    const slide = ++slides.current;
    void picturesPainted(element).then(() => {
      if (slide === slides.current) slideIn(element, fromRight);
    });
  }, [current, enabled, items, moves, waitForPictures]);

  const leave = (element: HTMLElement, target: T, direction: SwipeDirection) => {
    const travel = direction === "left" ? -TRAVEL_PERCENT : TRAVEL_PERCENT;
    const transition = `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in`;
    pose(element, `translateX(${travel}%)`, transition, OPACITY_AT_FULL_TRAVEL);
    slidOutAwaitingPick.current = true;
    timer.current = window.setTimeout(() => {
      onPick(target);
      timer.current = window.setTimeout(() => {
        if (slidOutAwaitingPick.current) springBack(element);
      }, IN_MS);
    }, OUT_MS);
  };

  const targetOf = (direction: SwipeDirection | null): T | null => {
    if (direction === "left") return next;
    if (direction === "right") return previous;
    return null;
  };

  useSwipe(zone, {
    axis: "x",
    enabled,
    onDrag: (offset) => {
      const element = moves.current;
      if (element === null) return;
      const towards = offset < 0 ? next : previous;
      const along = towards === null ? resist(offset) : offset;
      pose(element, `translateX(${along * follow}px)`, "none");
    },
    onEnd: (direction) => {
      const element = moves.current;
      const target = targetOf(direction);
      if (element === null) return;
      if (target === null || direction === null) {
        springBack(element);
      } else if (prefersReducedMotion()) {
        pose(element, "", "");
        onPick(target);
      } else {
        leave(element, target, direction);
      }
    },
  });

  return { previous, next };
}
