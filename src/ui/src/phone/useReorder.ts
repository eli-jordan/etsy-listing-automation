import { type CSSProperties, useEffect, useLayoutEffect, useState } from "react";
import { prefersReducedMotion } from "./motion";
import { pinchZoomed } from "./useSwipe";

/**
 * Drag to reorder a vertical list by a handle (src/ui/AGENTS.md, *Phone layout*). Nothing goes
 * through React while the finger moves: the rows are measured once when the drag starts, the
 * picked row follows the finger by a transform, and the others slide to where they would land.
 * On release the row settles into its slot in 160ms, then `onCommit(from, to)` runs and the
 * transforms are cleared in the render that commits, so nothing jumps. A drop `arrange` refuses
 * slides back. The handle takes the finger at once (`touch-action: none`), with no long press.
 */

/** Where every row lands for a move of `from` to `to`, as their indexes in the new order;
 * `null` refuses the drop, `undefined` is a plain move. */
export type Arrange = (from: number, to: number) => readonly number[] | null | undefined;

export interface ReorderOptions {
  count: number;
  onCommit: (from: number, to: number) => void;
  /** The list's own rules (the video stays second): the default moves the one row. */
  arrange?: Arrange;
  /** What scrolls at the edges: the document when null. */
  scroller?: () => HTMLElement | null;
}

const SETTLE_MS = 160;
const MAKE_ROOM = "transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1)";
const SETTLE = `transform ${SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
const LIFT = "scale(1.03)";
/** How close to an edge the finger scrolls the list, and the most it scrolls a frame. */
const EDGE_PX = 72;
const MAX_SCROLL_PX = 14;

interface Slot {
  top: number;
  height: number;
}

interface Drag {
  from: number;
  at: number;
  order: readonly number[] | null;
  startY: number;
  y: number;
  scroll0: number;
  slots: Slot[];
  gap: number;
  pointer: number;
  handle: HTMLElement;
  frame: number;
  still: boolean;
}

function moved(count: number, from: number, to: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  order.splice(from, 1);
  order.splice(to, 0, from);
  return order;
}

function isUnchanged(order: readonly number[]): boolean {
  return order.every((row, i) => row === i);
}

/** The top of each row (by index) when the rows are packed in `order` from the first top. */
function tops(drag: Drag, order: readonly number[]): number[] {
  const at: number[] = [];
  let y = drag.slots[0]?.top ?? 0;
  for (const row of order) {
    at[row] = y;
    y += (drag.slots[row]?.height ?? 0) + drag.gap;
  }
  return at;
}

function shift(element: HTMLElement | undefined, px: number, transition: string, lift = "") {
  if (element === undefined) return;
  element.style.transition = transition;
  if (px === 0 && lift === "") {
    element.style.transform = "";
    return;
  }
  const moved = `translate3d(0, ${px}px, 0)`;
  element.style.transform = lift === "" ? moved : `${moved} ${lift}`;
}

function scrollerOf(own: HTMLElement | null): HTMLElement {
  return own ?? (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** How far past the edge zone the finger is: negative above, positive below, 0 between. */
function pastEdge(scroller: HTMLElement, y: number): number {
  const box =
    scroller === document.scrollingElement
      ? { top: 0, bottom: window.innerHeight }
      : scroller.getBoundingClientRect();
  if (y < box.top + EDGE_PX) return y - (box.top + EDGE_PX);
  if (y > box.bottom - EDGE_PX) return y - (box.bottom - EDGE_PX);
  return 0;
}

/** The drag itself, outside React: it moves the rows through their elements. */
class RowDrag {
  private readonly rows = new Map<number, HTMLElement>();
  private live: Drag | null = null;
  private settling: number | undefined;
  private clearing = false;
  private options: ReorderOptions;

  constructor(
    options: ReorderOptions,
    private readonly dropped: () => void,
  ) {
    this.options = options;
  }

  update(options: ReorderOptions) {
    this.options = options;
  }

  rowRef(index: number) {
    return (element: HTMLElement | null) => {
      if (element === null) return;
      this.rows.set(index, element);
      return () => {
        if (this.rows.get(index) === element) this.rows.delete(index);
      };
    };
  }

  /** After a drop the rows are in their new order: take the transforms off before the paint. */
  afterRender(): (() => void) | undefined {
    if (!this.clearing) return undefined;
    this.clearing = false;
    for (const element of this.rows.values()) {
      element.style.transition = "none";
      element.style.transform = "";
      element.style.zIndex = "";
      element.removeAttribute("data-lifted");
    }
    const frame = requestAnimationFrame(() => {
      for (const element of this.rows.values()) element.style.transition = "";
    });
    return () => cancelAnimationFrame(frame);
  }

  stop() {
    if (this.live !== null) cancelAnimationFrame(this.live.frame);
    window.clearTimeout(this.settling);
  }

  begin(from: number, event: React.PointerEvent<HTMLElement>) {
    if (this.live !== null || event.button > 0 || !event.isPrimary) return;
    // A pinch-zoomed page keeps the finger for panning.
    if (pinchZoomed()) return;
    event.preventDefault();
    event.stopPropagation();
    window.clearTimeout(this.settling);
    const slots = Array.from({ length: this.options.count }, (_, row) => {
      const box = this.rows.get(row)?.getBoundingClientRect();
      return { top: box?.top ?? 0, height: box?.height ?? 0 };
    });
    const [first, second] = slots;
    const gap =
      first !== undefined && second !== undefined
        ? Math.max(0, second.top - first.top - first.height)
        : 0;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const still = prefersReducedMotion();
    const drag: Drag = {
      from,
      at: from,
      order: moved(slots.length, from, from),
      startY: event.clientY,
      y: event.clientY,
      scroll0: this.scroller().scrollTop,
      slots,
      gap,
      pointer: event.pointerId,
      handle,
      frame: 0,
      still,
    };
    this.live = drag;
    for (const [row, element] of this.rows) {
      element.style.transition = row === from || still ? "none" : MAKE_ROOM;
    }
    const picked = this.rows.get(from);
    if (picked !== undefined) {
      picked.setAttribute("data-lifted", "");
      picked.style.zIndex = "20";
      shift(picked, 0, "none", LIFT);
    }
    handle.addEventListener("pointermove", this.onMove);
    handle.addEventListener("pointerup", this.onUp);
    handle.addEventListener("pointercancel", this.onUp);
    drag.frame = requestAnimationFrame(this.tick);
    navigator.vibrate?.(8);
  }

  private scroller(): HTMLElement {
    return scrollerOf(this.options.scroller?.() ?? null);
  }

  private orderFor(from: number, to: number): readonly number[] | null {
    const ruled = this.options.arrange?.(from, to);
    return ruled === undefined ? moved(this.options.count, from, to) : ruled;
  }

  private paint(drag: Drag) {
    const dy = drag.y - drag.startY + (this.scroller().scrollTop - drag.scroll0);
    const me = drag.slots[drag.from] as Slot;
    // The insertion point: how many other rows' centres sit above the picked row's centre.
    const centre = me.top + dy + me.height / 2;
    const at = drag.slots.filter((s, i) => i !== drag.from && s.top + s.height / 2 < centre).length;
    if (at !== drag.at) {
      drag.at = at;
      drag.order = this.orderFor(drag.from, at);
      const landing = tops(drag, drag.order ?? moved(drag.slots.length, drag.from, drag.from));
      const transition = drag.still ? "none" : MAKE_ROOM;
      drag.slots.forEach((slot, row) => {
        if (row !== drag.from)
          shift(this.rows.get(row), (landing[row] ?? 0) - slot.top, transition);
      });
    }
    shift(this.rows.get(drag.from), dy, "none", LIFT);
  }

  private readonly tick = () => {
    const drag = this.live;
    if (drag === null) return;
    const list = this.scroller();
    const over = pastEdge(list, drag.y);
    if (over !== 0) {
      list.scrollTop += Math.max(-MAX_SCROLL_PX, Math.min(MAX_SCROLL_PX, over / 4));
      this.paint(drag);
    }
    drag.frame = requestAnimationFrame(this.tick);
  };

  private readonly onMove = (event: PointerEvent) => {
    const drag = this.live;
    if (drag === null || event.pointerId !== drag.pointer) return;
    drag.y = event.clientY;
    this.paint(drag);
  };

  private readonly onUp = (event: PointerEvent) => {
    const drag = this.live;
    if (drag === null || event.pointerId !== drag.pointer) return;
    cancelAnimationFrame(drag.frame);
    drag.handle.removeEventListener("pointermove", this.onMove);
    drag.handle.removeEventListener("pointerup", this.onUp);
    drag.handle.removeEventListener("pointercancel", this.onUp);
    this.live = null;
    if (event.type === "pointercancel") drag.order = null;
    if (drag.still) {
      this.finish(drag);
      return;
    }
    const slot = drag.slots[drag.from] as Slot;
    const landing = drag.order === null ? slot.top : (tops(drag, drag.order)[drag.from] ?? 0);
    const element = this.rows.get(drag.from);
    if (element !== undefined) {
      element.style.transition = SETTLE;
      element.style.transform = `translate3d(0, ${landing - slot.top}px, 0)`;
    }
    this.settling = window.setTimeout(() => this.finish(drag), SETTLE_MS);
  };

  private finish(drag: Drag) {
    this.clearing = true;
    const order = drag.order;
    if (order !== null && !isUnchanged(order)) this.options.onCommit(drag.from, drag.at);
    this.dropped();
  }
}

export function useReorder(options: ReorderOptions) {
  // Counts drops, so each one renders and clears its transforms even when the order is unchanged.
  const [, setDrops] = useState(0);
  const [drag] = useState(() => new RowDrag(options, () => setDrops((drops) => drops + 1)));

  useLayoutEffect(() => {
    drag.update(options);
  });
  useLayoutEffect(() => drag.afterRender());
  useEffect(() => () => drag.stop(), [drag]);

  return {
    /** Props for row `index`. */
    row: (index: number) => ({ ref: drag.rowRef(index) }),
    /** Props for row `index`'s handle. */
    handle: (index: number) => ({
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => drag.begin(index, event),
      style: { touchAction: "none" } satisfies CSSProperties,
      "data-swipe-ignore": "",
    }),
  };
}
