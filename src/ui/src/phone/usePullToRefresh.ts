import { type RefObject, useEffect, useEffectEvent } from "react";
import { pose, prefersReducedMotion, springBack } from "./motion";
import { ownedElsewhere, pinchZoomed } from "./useSwipe";

/**
 * Pull a phone page down from its top to load it again, as Mail and Messages
 * do: a Home Screen web app has no reload button and no pull of its own.
 *
 * The indicator follows half the finger, up to `MAX_PULL`. Let go past
 * `PULL_TO_REFRESH` and it rests at `RESTING` and spins until `onRefresh`
 * settles (at least `MIN_SPIN_MS`, so a fast load still reads as done);
 * short of it, it springs back.
 *
 * Touch events, not the pointer events `useSwipe` reads: a page that scrolls
 * hands a vertical drag to the browser, which cancels the pointer. The first
 * move decides: down while the page is at its top claims the gesture (and
 * stops iOS's rubber band), anything else leaves the touch alone. A touch in a
 * sheet, in something that scrolls on its own, or on a slider is never a pull.
 */

export const PULL_TO_REFRESH = 64;
const MAX_PULL = 96;
const RESTING = 56;
const FOLLOW = 0.5;
const MIN_SPIN_MS = 450;
const DECIDE_PX = 6;
const SETTLE = "transform 180ms ease-out, opacity 180ms ease-out";

interface Pull {
  x: number;
  y: number;
  claimed: boolean;
  distance: number;
}

function inASheet(target: EventTarget | null): boolean {
  return (
    document.querySelector("[data-phone-sheet]") !== null ||
    (target instanceof Element && target.closest("[role='dialog']") !== null)
  );
}

function show(indicator: HTMLElement, distance: number, transition = "") {
  const progress = Math.min(1, distance / PULL_TO_REFRESH);
  pose(
    indicator,
    `translateY(${distance}px) rotate(${progress * 270}deg)`,
    transition,
    `${progress}`,
  );
  indicator.toggleAttribute("data-armed", distance >= PULL_TO_REFRESH);
}

export function usePullToRefresh(
  indicator: RefObject<HTMLElement | null>,
  { enabled, onRefresh }: { enabled: boolean; onRefresh: () => Promise<unknown> },
): void {
  const refresh = useEffectEvent(() => onRefresh());

  useEffect(() => {
    const element = indicator.current;
    if (!element || !enabled) return;
    let pull: Pull | null = null;
    let busy = false;
    let live = true;

    const onStart = (event: TouchEvent) => {
      pull = null;
      const touch = event.touches[0];
      if (busy || event.touches.length !== 1 || touch === undefined) return;
      if (window.scrollY > 0 || pinchZoomed() || inASheet(event.target)) return;
      if (ownedElsewhere(event.target, document.body, "y")) return;
      pull = { x: touch.clientX, y: touch.clientY, claimed: false, distance: 0 };
    };

    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (pull === null || touch === undefined) return;
      const dx = touch.clientX - pull.x;
      const dy = touch.clientY - pull.y;
      if (!pull.claimed) {
        if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
        if (dy <= Math.abs(dx) || window.scrollY > 0 || !event.cancelable) {
          pull = null;
          return;
        }
        pull.claimed = true;
      }
      event.preventDefault();
      pull.distance = Math.min(MAX_PULL, Math.max(0, dy * FOLLOW));
      show(element, pull.distance);
    };

    const onEnd = () => {
      const done = pull;
      pull = null;
      if (done === null || !done.claimed) return;
      element.removeAttribute("data-armed");
      if (done.distance < PULL_TO_REFRESH) {
        springBack(element);
        return;
      }
      busy = true;
      const reduced = prefersReducedMotion();
      pose(element, `translateY(${RESTING}px) rotate(270deg)`, reduced ? "" : SETTLE, "1");
      element.setAttribute("data-busy", "");
      const minimum = new Promise((resolve) => window.setTimeout(resolve, MIN_SPIN_MS));
      void Promise.allSettled([refresh(), minimum]).then(() => {
        busy = false;
        if (!live) return;
        element.removeAttribute("data-busy");
        if (reduced) pose(element, "", "");
        else springBack(element);
      });
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      live = false;
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      element.removeAttribute("data-busy");
      element.removeAttribute("data-armed");
      pose(element, "", "");
    };
  }, [indicator, enabled]);
}
