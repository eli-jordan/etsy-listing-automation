import { type CSSProperties, useLayoutEffect, useState } from "react";
import { prefersReducedMotion } from "./motion";
import { pinchZoomed } from "./useSwipe";

/**
 * Drag a box over a picture to move what it stands for (src/ui/AGENTS.md, *Phone layout*): a
 * layer on a phone's image page. The box follows the finger through its own `translate`, so
 * nothing goes through React during the move and the box's `transform` (its rotation) stays its
 * own. On release `onDrop(id, dx, dy)` gets the move as a share of `area`'s width and height,
 * and the box drops its `translate` in the same task, so the render the drop causes places it
 * without a jump. A finger that barely moves is a tap, left to the box's own click.
 */

export interface DragMoveOptions {
  /** What a move is measured against. */
  area: () => HTMLElement | null;
  onDrop: (id: string, dx: number, dy: number) => void;
}

/** How far a finger goes before a tap becomes a drag. */
const TAP_PX = 6;
const BACK = "translate 180ms ease-out";

interface Drag {
  id: string;
  box: HTMLElement;
  pointer: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  moving: boolean;
}

class BoxDrag {
  private live: Drag | null = null;

  constructor(private options: DragMoveOptions) {}

  update(options: DragMoveOptions) {
    this.options = options;
  }

  begin(id: string, event: React.PointerEvent<HTMLElement>) {
    if (this.live !== null || event.button > 0 || !event.isPrimary) return;
    // A pinch-zoomed page keeps the finger for panning.
    if (pinchZoomed()) return;
    const box = event.currentTarget;
    box.setPointerCapture(event.pointerId);
    this.live = {
      id,
      box,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dx: 0,
      dy: 0,
      moving: false,
    };
    box.style.transition = "none";
    box.addEventListener("pointermove", this.onMove);
    box.addEventListener("pointerup", this.onUp);
    box.addEventListener("pointercancel", this.onUp);
  }

  private readonly onMove = (event: PointerEvent) => {
    const drag = this.live;
    if (drag === null || event.pointerId !== drag.pointer) return;
    drag.dx = event.clientX - drag.x;
    drag.dy = event.clientY - drag.y;
    if (!drag.moving && Math.hypot(drag.dx, drag.dy) < TAP_PX) return;
    drag.moving = true;
    drag.box.style.translate = `${drag.dx}px ${drag.dy}px`;
  };

  private readonly onUp = (event: PointerEvent) => {
    const drag = this.live;
    if (drag === null || event.pointerId !== drag.pointer) return;
    const { box } = drag;
    box.removeEventListener("pointermove", this.onMove);
    box.removeEventListener("pointerup", this.onUp);
    box.removeEventListener("pointercancel", this.onUp);
    this.live = null;
    const area = this.options.area()?.getBoundingClientRect();
    if (event.type === "pointercancel" || !drag.moving || !area?.width || !area.height) {
      box.style.transition = drag.moving && !prefersReducedMotion() ? BACK : "none";
      box.style.translate = "";
      return;
    }
    box.style.translate = "";
    this.options.onDrop(drag.id, drag.dx / area.width, drag.dy / area.height);
  };
}

export function useDragMove(options: DragMoveOptions) {
  const [drag] = useState(() => new BoxDrag(options));
  useLayoutEffect(() => {
    drag.update(options);
  });
  return {
    /** Props for the box standing for `id`; one that can't move (a locked layer) is tap-only. */
    handle: (id: string, movable = true) =>
      movable
        ? {
            onPointerDown: (event: React.PointerEvent<HTMLElement>) => drag.begin(id, event),
            style: { touchAction: "none" } satisfies CSSProperties,
            "data-swipe-ignore": "",
          }
        : {},
  };
}
