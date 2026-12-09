import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Dialog } from "./Dialog";

it("closes only the newest of two open dialogs on Escape, and nothing while onClose is null", () => {
  const closeOuter = vi.fn();
  const closeInner = vi.fn();
  const { rerender } = render(
    <>
      <Dialog title="Outer" onClose={closeOuter}>
        <button type="button">Outer button</button>
      </Dialog>
      <Dialog title="Inner" onClose={closeInner}>
        <button type="button">Inner button</button>
      </Dialog>
    </>,
  );
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(closeInner).toHaveBeenCalledOnce();
  expect(closeOuter).not.toHaveBeenCalled();

  rerender(
    <Dialog title="Busy" onClose={null}>
      <button type="button">Wait</button>
    </Dialog>,
  );
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "Busy" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});
