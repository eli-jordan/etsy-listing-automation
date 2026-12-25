import { fireEvent, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { framesAre } from "../../test/review";
import { forgetStill, stillOf, useHeldStills } from "./heldStills";

const URL = "/clip.mp4";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue(undefined);
  return () => forgetStill(URL);
});

function loading() {
  const clip = document.createElement("video");
  vi.spyOn(document, "createElement").mockReturnValueOnce(clip);
  const still = stillOf(URL);
  const come = vi.fn();
  still.whenSettled(come);
  return { clip, still, come };
}

it("keeps a still that the next page waits for already when the one before it goes", () => {
  const { unmount } = renderHook(() => useHeldStills([]));
  const { clip, come } = loading();
  unmount();
  fireEvent.error(clip);
  expect(come).toHaveBeenCalledOnce();
});

describe("a frame", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  it("that is there with the clip's place is drawn at once, and the clip let go", () => {
    framesAre("black");
    const { clip, still, come } = loading();
    fireEvent.loadedMetadata(clip);
    fireEvent.seeked(clip);
    expect(still).toMatchObject({ state: "drawn", canvas: expect.any(HTMLCanvasElement) });
    expect(come).toHaveBeenCalledOnce();
    expect(clip).not.toHaveAttribute("src");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("that comes a moment after the clip's place is waited for", () => {
    const frames = framesAre("missing");
    const { clip, still, come } = loading();
    fireEvent.loadedMetadata(clip);
    fireEvent.seeked(clip);
    vi.advanceTimersByTime(500);
    expect(still).toMatchObject({ state: "coming", canvas: null });
    expect(come).not.toHaveBeenCalled();
    expect(clip).toHaveAttribute("src", URL);
    frames.now = "black";
    vi.advanceTimersByTime(50);
    expect(still).toMatchObject({ state: "drawn", canvas: expect.any(HTMLCanvasElement) });
    expect(come).toHaveBeenCalledOnce();
    expect(clip).not.toHaveAttribute("src");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("that never comes is given up, and the clip let go", () => {
    framesAre("missing");
    const { clip, still, come } = loading();
    fireEvent.loadedMetadata(clip);
    fireEvent.seeked(clip);
    vi.advanceTimersByTime(3000);
    expect(still).toMatchObject({ state: "undrawn", canvas: null });
    expect(come).toHaveBeenCalledOnce();
    expect(clip).not.toHaveAttribute("src");
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["never gets to its place", "loadedMetadata"],
    ["is left unloaded by the browser", "suspend"],
  ] as const)("is given up when its clip %s", (_, last) => {
    const { clip, still, come } = loading();
    fireEvent[last](clip);
    vi.advanceTimersByTime(3000);
    expect(come).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(still.state).toBe("undrawn");
    expect(come).toHaveBeenCalledOnce();
  });

  it("isn't looked for any more after an error", () => {
    framesAre("missing");
    const { clip, still, come } = loading();
    fireEvent.seeked(clip);
    fireEvent.error(clip);
    vi.advanceTimersByTime(20_000);
    expect(still.state).toBe("failed");
    expect(come).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("isn't looked for any more once its clip is let go", () => {
    const frames = framesAre("missing");
    const { clip, still, come } = loading();
    fireEvent.seeked(clip);
    forgetStill(URL);
    expect(vi.getTimerCount()).toBe(0);
    frames.now = "black";
    vi.advanceTimersByTime(20_000);
    expect(still.canvas).toBeNull();
    expect(come).not.toHaveBeenCalled();
  });

  it("stays drawn whatever its clip says after it was let go", () => {
    framesAre("black");
    const { clip, still, come } = loading();
    fireEvent.seeked(clip);
    fireEvent.suspend(clip);
    fireEvent.error(clip);
    vi.advanceTimersByTime(20_000);
    expect(still.state).toBe("drawn");
    expect(come).toHaveBeenCalledOnce();
  });
});
