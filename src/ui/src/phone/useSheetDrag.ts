import { type RefObject, useEffect, useRef } from "react";
import { pose, prefersReducedMotion, springBack } from "./motion";
import { useIsPhone } from "./usePhone";
import { useSwipe } from "./useSwipe";

/**
 * The element stays slid out until the sheet closes (`enabled` goes false or
 * the hook unmounts), so a dialog's closing animation never shows it
 * flashing back into place first.
 */

export interface SheetGrow {
  onDrag: (pxAboveStart: number) => void;
  onRelease: (swipedUp: boolean) => void;
}

export interface SheetDragOptions {
  onDismiss: () => void;
  enabled?: boolean;
  /** The element that moves, when it is not `zone` itself. */
  moves?: RefObject<HTMLElement | null>;
  /** For something with no box of its own to read as leaving. */
  fade?: boolean;
  grow?: SheetGrow;
}

const OUT_MS = 180;

const FADE_FLOOR = 0.4;
const FADE_DISTANCE_PX = 400;

function fadeAt(down: number): string {
  return String(Math.max(FADE_FLOOR, 1 - down / FADE_DISTANCE_PX));
}

export function useSheetDrag(zone: RefObject<HTMLElement | null>, options: SheetDragOptions): void {
  const { onDismiss, fade = false, grow } = options;
  const isPhone = useIsPhone();
  const enabled = isPhone && (options.enabled ?? true);
  const moves = options.moves ?? zone;
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    const element = moves.current;
    return () => {
      window.clearTimeout(timer.current);
      if (element) pose(element, "", "");
    };
  }, [enabled, moves]);

  const leave = (element: HTMLElement) => {
    const opacity = element.style.opacity;
    pose(element, "translateY(100%)", `transform ${OUT_MS}ms ease-in`, opacity);
    timer.current = window.setTimeout(onDismiss, OUT_MS);
  };

  useSwipe(zone, {
    axis: "y",
    enabled,
    onDrag: (offset) => {
      const element = moves.current;
      if (element === null) return;
      const distance = Math.max(offset, 0);
      pose(
        element,
        distance ? `translateY(${distance}px)` : "",
        "none",
        fade && distance ? fadeAt(distance) : "",
      );
      if (offset < 0) grow?.onDrag(-offset);
    },
    onEnd: (swipe) => {
      const element = moves.current;
      grow?.onRelease(swipe === "up");
      if (element === null) return;
      if (swipe !== "down") {
        springBack(element);
      } else if (prefersReducedMotion()) {
        pose(element, "", "");
        onDismiss();
      } else {
        leave(element);
      }
    },
  });
}
