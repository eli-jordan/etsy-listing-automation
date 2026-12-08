import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onPhone, zoomedTo } from "../test/touch";
import { usePullToRefresh } from "./usePullToRefresh";

function Page({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const indicator = useRef<HTMLDivElement>(null);
  usePullToRefresh(indicator, { enabled: true, onRefresh });
  return (
    <>
      <div ref={indicator} data-testid="indicator" />
      <p data-testid="content">The page</p>
    </>
  );
}

/** jsdom has no Touch, so each event carries plain touch points. */
function send(target: Element, type: string, points: { clientX: number; clientY: number }[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: points });
  target.dispatchEvent(event);
  return event;
}

/** One finger from `from` down or up to `to`; returns the last move. */
function pull(target: Element, from: [number, number], to: [number, number], lift = true) {
  send(target, "touchstart", [{ clientX: from[0], clientY: from[1] }]);
  let last: Event | null = null;
  for (let step = 1; step <= 4; step += 1) {
    const t = step / 4;
    last = send(target, "touchmove", [
      { clientX: from[0] + (to[0] - from[0]) * t, clientY: from[1] + (to[1] - from[1]) * t },
    ]);
  }
  if (lift) send(target, "touchend", []);
  return last;
}

const indicator = () => screen.getByTestId("indicator");
const content = () => screen.getByTestId("content");

beforeEach(() => {
  vi.useFakeTimers();
  onPhone();
  window.scrollTo = vi.fn();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("pull to refresh", () => {
  it("follows half the finger down from the top of the page, and takes over the drag", () => {
    render(<Page onRefresh={vi.fn(() => Promise.resolve())} />);

    const move = pull(content(), [100, 100], [100, 180], false);

    expect(indicator().style.transform).toBe("translateY(40px) rotate(168.75deg)");
    expect(move?.defaultPrevented).toBe(true);
    expect(indicator().hasAttribute("data-armed")).toBe(false);
  });

  it("arms once letting go would refresh", () => {
    render(<Page onRefresh={vi.fn(() => Promise.resolve())} />);
    pull(content(), [100, 100], [100, 260], false);
    expect(indicator().hasAttribute("data-armed")).toBe(true);
  });

  it("refreshes past the threshold and spins until the load settles", async () => {
    let finish = () => {};
    const onRefresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<Page onRefresh={onRefresh} />);

    pull(content(), [100, 100], [100, 260]);

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(indicator().hasAttribute("data-busy")).toBe(true);
    expect(indicator().style.transform).toBe("translateY(56px) rotate(270deg)");

    await act(async () => vi.advanceTimersByTime(1000));
    expect(indicator().hasAttribute("data-busy")).toBe(true);

    await act(async () => finish());
    expect(indicator().hasAttribute("data-busy")).toBe(false);
  });

  it("keeps spinning a moment even when the load is instant", async () => {
    render(<Page onRefresh={() => Promise.resolve()} />);
    pull(content(), [100, 100], [100, 260]);

    await act(async () => vi.advanceTimersByTime(100));
    expect(indicator().hasAttribute("data-busy")).toBe(true);

    await act(async () => vi.advanceTimersByTime(400));
    expect(indicator().hasAttribute("data-busy")).toBe(false);
  });

  it("springs back without refreshing when let go short of the threshold", () => {
    const onRefresh = vi.fn(() => Promise.resolve());
    render(<Page onRefresh={onRefresh} />);

    pull(content(), [100, 100], [100, 200]);

    expect(onRefresh).not.toHaveBeenCalled();
    expect(indicator().style.transform).toBe("");
  });

  it("ignores another pull while one is still loading", () => {
    const onRefresh = vi.fn(() => new Promise<void>(() => {}));
    render(<Page onRefresh={onRefresh} />);

    pull(content(), [100, 100], [100, 260]);
    pull(content(), [100, 100], [100, 260]);

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the page is scrolled down", () => Object.defineProperty(window, "scrollY", { value: 300 })],
    ["the page is pinch-zoomed", () => zoomedTo(2)],
    [
      "a sheet is open",
      () => {
        const sheet = document.createElement("div");
        sheet.setAttribute("data-phone-sheet", "");
        document.body.append(sheet);
      },
    ],
  ])("leaves the drag to the page when %s", (_, arrange) => {
    const onRefresh = vi.fn(() => Promise.resolve());
    render(<Page onRefresh={onRefresh} />);
    arrange();

    const move = pull(content(), [100, 100], [100, 260]);

    expect(move?.defaultPrevented).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("leaves a drag up, or one that starts sideways, to the page", () => {
    const onRefresh = vi.fn(() => Promise.resolve());
    render(<Page onRefresh={onRefresh} />);

    expect(pull(content(), [100, 300], [100, 100])?.defaultPrevented).toBe(false);
    expect(pull(content(), [100, 100], [260, 180])?.defaultPrevented).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("does nothing on the desktop layout", () => {
    onPhone({ phone: false });
    const onRefresh = vi.fn(() => Promise.resolve());
    function Desktop() {
      const ref = useRef<HTMLDivElement>(null);
      usePullToRefresh(ref, { enabled: false, onRefresh });
      return <div ref={ref} data-testid="content" />;
    }
    render(<Desktop />);

    expect(pull(content(), [100, 100], [100, 260])?.defaultPrevented).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
