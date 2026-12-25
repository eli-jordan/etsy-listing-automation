import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAboveKeyboard } from "./useAboveKeyboard";

function Page() {
  const page = useRef<HTMLDivElement>(null);
  useAboveKeyboard(page);
  return (
    <div ref={page} data-testid="page">
      <textarea aria-label="Title" />
    </div>
  );
}

/** What of an 800 px window the browser says is left to see. */
function windowShows(left: { height: number; offsetTop?: number; scale?: number }) {
  Object.assign(viewport, { offsetTop: 0, scale: 1, ...left });
  act(() => void viewport.dispatchEvent(new Event("resize")));
}

let viewport: EventTarget;

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("ends the page at the keyboard, with the field that is written in still on it", () => {
  render(<Page />);
  const field = screen.getByLabelText("Title");
  field.focus();
  const shown = vi.spyOn(field, "scrollIntoView");
  windowShows({ height: 460, offsetTop: 40 });
  expect(screen.getByTestId("page")).toHaveStyle({
    maxHeight: "460px",
    transform: "translateY(40px)",
  });
  expect(shown).toHaveBeenCalledWith({ block: "nearest" });

  windowShows({ height: 800 });
  expect(screen.getByTestId("page").style.maxHeight).toBe("");
  expect(screen.getByTestId("page").style.transform).toBe("");
});

it("leaves the page alone for a browser's bars and for a pinch", () => {
  render(<Page />);
  windowShows({ height: 730 });
  expect(screen.getByTestId("page").style.maxHeight).toBe("");
  windowShows({ height: 400, scale: 2 });
  expect(screen.getByTestId("page").style.maxHeight).toBe("");
});

it("says on the page while the keyboard is up, for what keeps clear of the home bar", () => {
  render(<Page />);
  const page = screen.getByTestId("page");
  expect(page).not.toHaveAttribute("data-over-keyboard");
  windowShows({ height: 460 });
  expect(page).toHaveAttribute("data-over-keyboard");
  windowShows({ height: 800 });
  expect(page).not.toHaveAttribute("data-over-keyboard");
});
