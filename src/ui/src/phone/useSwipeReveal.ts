import { type RefObject, type SyntheticEvent, useEffect, useRef, useState } from "react";
import { useSwipe } from "./useSwipe";

/** How far past the open position the finger may pull before it stops following. */
const OVERPULL = 40;

/** Swipe left to reveal what sits `width` px behind an element; swipe right, tap it, or press
 * anywhere outside its parent (the row, with what it reveals) to cover them again, so one row
 * of a list is open at a time. The element follows the finger 1:1 and settles open or shut when
 * it lets go. A drag never counts as a tap on what it started on. */
export function useSwipeReveal(zone: RefObject<HTMLElement | null>, width: number) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<number | null>(null);
  const moved = useRef(false);
  const current = useRef(0);
  const settle = (to: number) => {
    current.current = to;
    setOffset(to);
  };

  const open = offset < 0;
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      const row = zone.current?.parentElement;
      if (row && event.target instanceof Node && !row.contains(event.target)) settle(0);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open, zone]);

  useSwipe(zone, {
    axis: "x",
    enabled: width > 0,
    onDrag: (dx) => {
      start.current ??= current.current;
      moved.current = true;
      setDragging(true);
      const to = Math.max(-(width + OVERPULL), Math.min(0, start.current + dx));
      current.current = to;
      setOffset(to);
    },
    onEnd: (direction) => {
      start.current = null;
      setDragging(false);
      if (direction === "left") settle(-width);
      else if (direction === "right") settle(0);
      else settle(current.current <= -width / 2 ? -width : 0);
    },
  });

  return {
    offset,
    dragging,
    close: () => settle(0),
    open: () => settle(-width),
    /** On the moving element: a new touch starts fresh. */
    onPointerDownCapture: () => {
      moved.current = false;
    },
    /** On the moving element: the click a drag ends with goes nowhere, and a tap on an
     * open element closes it rather than opening what it shows. */
    onClickCapture: (event: SyntheticEvent) => {
      if (!moved.current && current.current === 0) return;
      event.preventDefault();
      event.stopPropagation();
      if (!moved.current) settle(0);
      moved.current = false;
    },
  };
}
