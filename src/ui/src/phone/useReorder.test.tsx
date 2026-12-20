import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drag, onPhone, zoomedTo } from "../test/touch";
import { type Arrange, useReorder } from "./useReorder";

/** Five rows 50px tall with 10px between them, the list scrolling in a 300px box. */
const ROWS = ["a", "b", "c", "d", "e"];
const ROW = 50;
const STEP = 60;

function List({
  onCommit,
  arrange,
}: {
  onCommit: (from: number, to: number) => void;
  arrange?: Arrange;
}) {
  const box = useRef<HTMLDivElement>(null);
  const reorder = useReorder({
    count: ROWS.length,
    onCommit,
    scroller: () => box.current,
    ...(arrange === undefined ? {} : { arrange }),
  });
  return (
    <div ref={box} data-testid="box">
      {ROWS.map((row, index) => (
        <div key={row} data-testid={`row-${row}`} {...reorder.row(index)}>
          <span data-testid={`handle-${row}`} {...reorder.handle(index)} />
        </div>
      ))}
    </div>
  );
}

function laidOut(box: { top: number; height: number }) {
  const rect = (top: number, height: number) =>
    ({
      top,
      height,
      bottom: top + height,
      left: 0,
      right: 300,
      width: 300,
      x: 0,
      y: top,
    }) as DOMRect;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const id = this.getAttribute("data-testid") ?? "";
    if (id === "box") return rect(box.top, box.height);
    const index = ROWS.indexOf(id.replace("row-", ""));
    return rect(box.top + index * STEP - screen.getByTestId("box").scrollTop, ROW);
  });
}

const row = (name: string) => screen.getByTestId(`row-${name}`);
const handle = (name: string) => screen.getByTestId(`handle-${name}`);
/** Row `b`'s centre is at 85: a finger there, moved by `dy`. */
const holdB = (dy: number, lift = false) => drag(handle("b"), [20, 85], [20, 85 + dy], { lift });

beforeEach(() => {
  vi.useFakeTimers();
  laidOut({ top: 0, height: 1000 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useReorder on a phone", () => {
  beforeEach(() => onPhone());

  it("leaves the page alone under the handle, which takes the finger at once", () => {
    render(<List onCommit={vi.fn()} />);
    expect(handle("b").style.touchAction).toBe("none");
  });

  it("follows the finger with the picked row, lifted", () => {
    render(<List onCommit={vi.fn()} />);
    holdB(20);
    expect(row("b").style.transform).toBe("translate3d(0, 20px, 0) scale(1.03)");
    expect(row("b").style.transition).toBe("none");
    expect(row("b")).toHaveAttribute("data-lifted");
  });

  it("makes room where the row's centre passes another's", () => {
    render(<List onCommit={vi.fn()} />);
    // b's centre, 85 + 100, has passed c's (145) but not d's (205).
    holdB(100);
    expect(row("c").style.transform).toBe(`translate3d(0, -${STEP}px, 0)`);
    expect(row("d").style.transform).toBe("");
    expect(row("a").style.transform).toBe("");
  });

  it("settles into its slot in 160ms, then commits the move", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} />);
    holdB(130, true);
    // Its centre passed c's and d's: b lands fourth.
    expect(row("b").style.transform).toBe(`translate3d(0, ${2 * STEP}px, 0)`);
    expect(row("b").style.transition).toContain("160ms");
    act(() => vi.advanceTimersByTime(159));
    expect(onCommit).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onCommit).toHaveBeenCalledWith(1, 3);
  });

  it("clears every row's transform once the move is committed", () => {
    render(<List onCommit={vi.fn()} />);
    holdB(130, true);
    act(() => vi.advanceTimersByTime(200));
    for (const name of ROWS) expect(row(name).style.transform).toBe("");
    expect(row("b")).not.toHaveAttribute("data-lifted");
  });

  it("commits nothing for a row put back where it was", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} />);
    holdB(10, true);
    act(() => vi.advanceTimersByTime(500));
    expect(onCommit).not.toHaveBeenCalled();
  });

  const refuseTop: Arrange = (_from, to) => (to === 0 ? null : undefined);

  it("makes no room for a drop the list refuses", () => {
    render(<List onCommit={vi.fn()} arrange={refuseTop} />);
    holdB(-60);
    expect(row("a").style.transform).toBe("");
  });

  it("slides a refused drop back to its place and commits nothing", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} arrange={refuseTop} />);
    holdB(-60, true);
    expect(row("b").style.transform).toBe("translate3d(0, 0px, 0)");
    act(() => vi.advanceTimersByTime(500));
    expect(onCommit).not.toHaveBeenCalled();
    expect(row("b").style.transform).toBe("");
  });

  it("moves the others where the list's own rules put them", () => {
    // A list that keeps row b second: moving d to the top puts it first and pushes a third.
    const keepSecond: Arrange = (from, to) =>
      from === 3 && to === 0 ? [3, 1, 0, 2, 4] : undefined;
    render(<List onCommit={vi.fn()} arrange={keepSecond} />);
    drag(handle("d"), [20, 205], [20, 10], { lift: false });
    expect(row("b").style.transform).toBe("");
    expect(row("a").style.transform).toBe(`translate3d(0, ${2 * STEP}px, 0)`);
    expect(row("c").style.transform).toBe(`translate3d(0, ${STEP}px, 0)`);
  });

  it("scrolls the list while the finger is near its bottom edge", () => {
    laidOut({ top: 0, height: 300 });
    render(<List onCommit={vi.fn()} />);
    const box = screen.getByTestId("box");
    let scrolled = 0;
    Object.defineProperty(box, "scrollTop", {
      get: () => scrolled,
      set: (to: number) => (scrolled = to),
    });
    holdB(200);
    act(() => vi.advanceTimersByTime(100));
    expect(box.scrollTop).toBeGreaterThan(0);
    // The scrolled distance counts as the finger's: the row stays under it.
    expect(row("b").style.transform).toBe(
      `translate3d(0, ${200 + box.scrollTop}px, 0) scale(1.03)`,
    );
  });

  it("ignores a second finger while one drags", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} />);
    holdB(130);
    drag(handle("d"), [20, 205], [20, 10]);
    expect(row("d").style.transform).toBe(`translate3d(0, -${STEP}px, 0)`);
  });
});

describe("useReorder with reduced motion", () => {
  beforeEach(() => onPhone({ reducedMotion: true }));

  it("moves rows without sliding them", () => {
    render(<List onCommit={vi.fn()} />);
    holdB(100);
    expect(row("c").style.transition).toBe("none");
  });

  it("commits on release, with no settle", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} />);
    act(() => holdB(130, true));
    expect(onCommit).toHaveBeenCalledWith(1, 3);
    expect(row("b").style.transform).toBe("");
  });
});

describe("useReorder on a pinch-zoomed page", () => {
  beforeEach(() => {
    onPhone();
    zoomedTo(2.5);
  });

  it("leaves the finger to pan the page", () => {
    const onCommit = vi.fn();
    render(<List onCommit={onCommit} />);
    holdB(130, true);
    act(() => vi.advanceTimersByTime(500));
    expect(row("b").style.transform).toBe("");
    expect(onCommit).not.toHaveBeenCalled();
  });
});
