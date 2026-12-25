import { fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { stillOf, useHeldStills } from "./heldStills";

it("keeps a still that the next page waits for already when the one before it goes", () => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue(undefined);
  const { unmount } = renderHook(() => useHeldStills([]));
  const clip = document.createElement("video");
  vi.spyOn(document, "createElement").mockReturnValueOnce(clip);
  const come = vi.fn();
  stillOf("/clip.mp4").whenSettled(come);
  unmount();
  fireEvent.error(clip);
  expect(come).toHaveBeenCalledOnce();
});
