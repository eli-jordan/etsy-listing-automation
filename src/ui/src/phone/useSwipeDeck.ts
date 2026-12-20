import { type RefObject, useEffect, useRef } from "react";
import { pose, prefersReducedMotion, springBack } from "./motion";
import { useIsPhone } from "./usePhone";
import { useSwipe } from "./useSwipe";

/**
 * PROTOTYPE (throwaway, Pinterest review deck): a card that follows the finger sideways,
 * tilting as it goes, and flies off to decide: right approves, left skips. None of the
 * shared gestures decides by direction (usePager pages between items), so the prototype
 * adds this one. `fling` runs the same exit for the buttons. The card's `--deck-x`
 * (-1 to 1) lets the stylesheet fade in an Approve or Skip stamp while dragging.
 */
const FLY_MS = 220;
const TILT_DEG_PER_PX = 0.06;

export type DeckDecision = "approve" | "skip";

export function useSwipeDeck(
  zone: RefObject<HTMLElement | null>,
  { onDecide, enabled = true }: { onDecide: (decision: DeckDecision) => void; enabled?: boolean },
): { fling: (decision: DeckDecision) => void } {
  const isPhone = useIsPhone();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const lean = (element: HTMLElement, offset: number) => {
    element.style.setProperty("--deck-x", String(Math.max(-1, Math.min(1, offset / 120))));
  };

  const fling = (decision: DeckDecision) => {
    const element = zone.current;
    if (element === null || prefersReducedMotion()) {
      onDecide(decision);
      return;
    }
    const sign = decision === "approve" ? 1 : -1;
    lean(element, sign * 120);
    pose(
      element,
      `translateX(${sign * 130}vw) rotate(${sign * 22}deg)`,
      `transform ${FLY_MS}ms ease-in, opacity ${FLY_MS}ms ease-in`,
      "0.4",
    );
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      onDecide(decision);
      pose(element, "", "none");
      lean(element, 0);
      element.getBoundingClientRect();
      element.style.transition = "";
    }, FLY_MS);
  };

  useSwipe(zone, {
    axis: "x",
    enabled: isPhone && enabled,
    onDrag: (offset) => {
      const element = zone.current;
      if (element === null) return;
      lean(element, offset);
      pose(element, `translateX(${offset}px) rotate(${offset * TILT_DEG_PER_PX}deg)`, "none");
    },
    onEnd: (direction) => {
      const element = zone.current;
      if (element === null) return;
      if (direction === "left") fling("skip");
      else if (direction === "right") fling("approve");
      else {
        lean(element, 0);
        springBack(element);
      }
    },
  });

  return { fling };
}
