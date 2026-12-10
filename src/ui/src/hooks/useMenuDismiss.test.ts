import { fireEvent, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useMenuDismiss } from "./useMenuDismiss";

it("dismisses on an outside click or Escape and removes listeners on unmount", () => {
  const inside = document.createElement("div");
  document.body.append(inside);
  const ref = { current: inside };
  const close = vi.fn();
  const { unmount } = renderHook(() => useMenuDismiss(true, ref, close));
  fireEvent.mouseDown(inside);
  expect(close).not.toHaveBeenCalled();
  fireEvent.mouseDown(document.body);
  expect(close).toHaveBeenCalled();
  close.mockClear();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(close).toHaveBeenCalled();
  unmount();
  close.mockClear();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(close).not.toHaveBeenCalled();
  inside.remove();
});
