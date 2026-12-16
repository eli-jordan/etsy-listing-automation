import { type MouseEvent, type PointerEvent, type TouchEvent, useEffect, useRef } from "react";

const HOLD_MS = 450;
/** How far a finger may wander and still be holding. */
const SLOP = 10;

/** A finger held still calls `onHold` with where it is. Android reports a long press as
 * `contextmenu` too, which is the same hold; iOS reports none, hence the timer. Lifting the
 * finger afterwards presses nothing. Without `onHold` the element keeps the browser's own. */
export function useLongPress(onHold: ((x: number, y: number) => void) | undefined) {
  const down = useRef<{ x: number; y: number; timer: number } | null>(null);
  const held = useRef(false);
  const cancel = () => {
    window.clearTimeout(down.current?.timer);
    down.current = null;
  };
  useEffect(() => cancel, []);
  if (!onHold) return {};
  const hold = (x: number, y: number) => {
    cancel();
    if (held.current) return;
    held.current = true;
    onHold(x, y);
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      cancel();
      held.current = false;
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      const { clientX: x, clientY: y } = event;
      down.current = { x, y, timer: window.setTimeout(() => hold(x, y), HOLD_MS) };
    },
    onPointerMove: (event: PointerEvent) => {
      const from = down.current;
      if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > SLOP) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
      hold(event.clientX, event.clientY);
    },
    // The mouse events and click a browser makes up from the touch would press what the hold
    // opened, or dismiss it.
    onTouchEnd: (event: TouchEvent) => {
      if (held.current && event.cancelable) event.preventDefault();
    },
  };
}
