import { render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pageUsable } from "./start";
import { ShownPath, usePageUsable } from "./usable";

vi.mock("./start", () => ({ pageUsable: vi.fn() }));

function Page({ usable }: { usable: boolean }) {
  usePageUsable(usable);
  return null;
}

const at = (path: string | null, usable: boolean) => (
  <ShownPath value={path}>
    <Page usable={usable} />
  </ShownPath>
);

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(pageUsable).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("waits for the page's content, and for it to be painted", () => {
  const { rerender } = render(at("/listings", false));
  vi.advanceTimersByTime(1000);
  expect(pageUsable).not.toHaveBeenCalled();

  rerender(at("/listings", true));
  expect(pageUsable).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20);
  expect(vi.mocked(pageUsable).mock.calls).toEqual([["/listings"]]);
});

it("tells again for another address the same page stays on screen for", () => {
  const { rerender } = render(at("/listings/a/images/1", true));
  vi.advanceTimersByTime(20);
  rerender(at("/listings/a", true));
  vi.advanceTimersByTime(20);

  expect(vi.mocked(pageUsable).mock.calls).toEqual([["/listings/a/images/1"], ["/listings/a"]]);
});

it("says nothing for a page left before it was painted", () => {
  const { unmount } = render(at("/listings", true));
  unmount();
  vi.advanceTimersByTime(1000);
  expect(pageUsable).not.toHaveBeenCalled();
});

it("doesn't wait in a hidden tab, which paints nothing", () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  render(at("/listings", true));
  expect(pageUsable).toHaveBeenCalledWith("/listings");
});

it("says nothing outside the shell", () => {
  render(at(null, true));
  vi.advanceTimersByTime(1000);
  expect(pageUsable).not.toHaveBeenCalled();
});
