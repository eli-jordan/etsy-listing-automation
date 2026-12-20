import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { drag, onPhone, zoomedTo } from "../test/touch";
import { useDragMove } from "./useDragMove";

/** The finger `drag` put down last, for cancelling it. */
let finger = 0;
window.addEventListener("pointerdown", (event) => (finger = event.pointerId), true);

/** A 200×100 picture with one box on it. */
function Picture({
  onDrop,
  movable = true,
}: {
  onDrop: (id: string, dx: number, dy: number) => void;
  movable?: boolean;
}) {
  const area = useRef<HTMLDivElement>(null);
  const move = useDragMove({ area: () => area.current, onDrop });
  return (
    <div ref={area} data-testid="area">
      <button type="button" {...move.handle("badge", movable)}>
        Badge
      </button>
    </div>
  );
}

const box = () => screen.getByRole("button", { name: "Badge" });

/** The finger `drag` left down comes off the box at (x, y). */
function lift(type: "pointerup" | "pointercancel", x: number, y: number) {
  act(() => {
    box().dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerId: finger, clientX: x, clientY: y }),
    );
  });
}

beforeEach(() => {
  onPhone();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top: 0,
    left: 0,
    right: 200,
    bottom: 100,
    width: 200,
    height: 100,
    x: 0,
    y: 0,
  } as DOMRect);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("follows the finger, then reports the drop as a share of the picture", () => {
  const onDrop = vi.fn();
  render(<Picture onDrop={onDrop} />);

  act(() => drag(box(), [50, 50], [90, 30], { lift: false }));
  expect(box().style.translate).toBe("40px -20px");
  expect(onDrop).not.toHaveBeenCalled();

  lift("pointerup", 90, 30);
  expect(onDrop).toHaveBeenCalledWith("badge", 0.2, -0.2);
  expect(box().style.translate).toBe("");
});

it("leaves a tap to the box's click", () => {
  const onDrop = vi.fn();
  render(<Picture onDrop={onDrop} />);

  act(() => drag(box(), [50, 50], [52, 51]));

  expect(onDrop).not.toHaveBeenCalled();
  expect(box().style.translate).toBe("");
});

it("takes the finger at once, and a locked box not at all", () => {
  const { unmount } = render(<Picture onDrop={vi.fn()} />);
  expect(box().style.touchAction).toBe("none");
  unmount();

  const onDrop = vi.fn();
  render(<Picture onDrop={onDrop} movable={false} />);
  act(() => drag(box(), [50, 50], [150, 50]));
  expect(onDrop).not.toHaveBeenCalled();
  expect(box().style.touchAction).not.toBe("none");
});

it("puts a cancelled drag back without dropping it", () => {
  const onDrop = vi.fn();
  render(<Picture onDrop={onDrop} />);
  act(() => drag(box(), [50, 50], [120, 50], { lift: false }));

  lift("pointercancel", 120, 50);

  expect(onDrop).not.toHaveBeenCalled();
  expect(box().style.translate).toBe("");
});

it("leaves a pinch-zoomed page's finger alone", () => {
  zoomedTo(2);
  const onDrop = vi.fn();
  render(<Picture onDrop={onDrop} />);

  act(() => drag(box(), [50, 50], [150, 50]));

  expect(onDrop).not.toHaveBeenCalled();
});
