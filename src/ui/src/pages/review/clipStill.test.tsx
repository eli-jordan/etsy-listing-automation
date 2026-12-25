import { act, fireEvent, isInaccessible, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { framesAre } from "../../test/review";
import { useHeldStills } from "./heldStills";
import { ClipStill } from "./parts/ClipStill";
import { Board, newBoard } from "./pictureBoard";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue(undefined);
  return () => vi.useRealTimers();
});

const board = newBoard();
const failed = vi.fn();

function Stills({ clips }: { clips: (string | null)[] }) {
  useHeldStills(null);
  return (
    <Board.Provider value={board}>
      {clips.map((place, at) => (
        <p key={at} data-testid={`${at}`}>
          <ClipStill url={`/${at}.mp4`} place={place} onError={failed} />
        </p>
      ))}
    </Board.Provider>
  );
}

/** Shows clips the browser loads and gives no frame of, each in its place. */
function shown(...clips: (string | null)[]) {
  framesAre("missing");
  const made: HTMLVideoElement[] = [];
  const create = document.createElement.bind(document);
  const spy = vi.spyOn(document, "createElement").mockImplementation((tag: string, options) => {
    const element = create(tag, options);
    if (element instanceof HTMLVideoElement) made.push(element);
    return element;
  });
  const page = render(<Stills clips={clips} />);
  spy.mockRestore();
  act(() => {
    made.forEach((clip) => fireEvent.seeked(clip));
    vi.advanceTimersByTime(3000);
  });
  return page;
}

const clipIn = (at: number) => screen.getByTestId(at).querySelector("video");

it("shows the clip itself at rest where no frame of it could be drawn", () => {
  shown("clip");
  expect(clipIn(0)).toHaveAttribute("src", "/0.mp4#t=0.5");
  expect(clipIn(0)).toHaveProperty("muted", true);
  expect(clipIn(0)).not.toHaveAttribute("autoplay");
  expect(board.of("clip")).toBe("loaded");
  expect(failed).not.toHaveBeenCalled();
});

it("is as silent as a still: what holds it says its name", () => {
  shown("clip");
  const parts = [...screen.getByTestId(0).querySelectorAll("video, svg")];
  expect(parts.map(isInaccessible)).toEqual([true, true]);
});

it("says that it didn't load when the clip itself then fails", () => {
  shown("clip");
  const clip = clipIn(0);
  if (clip) fireEvent.error(clip);
  expect(board.of("clip")).toBe("failed");
  expect(screen.getByTestId(0)).toHaveTextContent("");
  expect(screen.getByTestId(0).querySelector("video, svg")).toBeNull();
  expect(failed).toHaveBeenCalledOnce();
});

it("loads one clip at a time, and none where nobody waits for it", () => {
  const { rerender } = shown(null, "one", "two");
  expect([0, 1, 2].map((at) => clipIn(at)?.getAttribute("src") ?? null)).toEqual([
    null,
    "/1.mp4#t=0.5",
    null,
  ]);
  for (const at of [0, 1, 2])
    expect(screen.getByTestId(at).querySelector("svg")).toBeInTheDocument();
  const clip = clipIn(1);
  rerender(<Stills clips={[]} />);
  expect(clip).not.toHaveAttribute("src");
  expect(board.state()).toBe("loaded");
});
