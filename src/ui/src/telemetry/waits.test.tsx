import { render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PageView } from "./pageView";
import { report } from "./report";
import { openView, wasHiddenSince } from "./start";
import { startWait, useWait, waitUntilQuiet } from "./waits";

vi.mock("./report", () => ({ report: vi.fn() }));
vi.mock("./start", () => ({ openView: vi.fn(), wasHiddenSince: vi.fn(() => false) }));

const page = { id: "5e55.71e3", page: { pattern: "/listings/:name" } } as PageView;

/** Each reported wait's name, length and end, the first two frames after it included. */
const waits = () =>
  vi.mocked(report).mock.calls.map(([{ name, duration_ms, attributes }]) => ({
    name,
    ms: Math.round(duration_ms / 100) * 100,
    finished: attributes?.finished,
  }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(report).mockClear();
  vi.mocked(openView).mockReturnValue(page);
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it("times a wait until its result is painted, for the page it began on", () => {
  const wait = startWait("save");
  vi.advanceTimersByTime(300);
  wait.done();
  expect(report).not.toHaveBeenCalled();
  vi.advanceTimersByTime(20);
  wait.unfinished();

  expect(waits()).toEqual([{ name: "save", ms: 300, finished: true }]);
  expect(vi.mocked(report).mock.calls[0]?.[0]).toMatchObject({
    kind: "wait",
    view: "5e55.71e3",
    attributes: { page: "/listings/:name", hidden: false },
  });
});

it("records nothing for an edit a newer one replaced, nor while no page is timed", () => {
  startWait("redraw preview").replaced();
  vi.mocked(openView).mockReturnValue(undefined);
  startWait("save").done();
  waitUntilQuiet("switch tab");
  vi.advanceTimersByTime(40_000);
  expect(report).not.toHaveBeenCalled();
});

it("calls a wait unfinished when its page was left, and says when it was hidden", () => {
  const wait = startWait("save");
  vi.mocked(openView).mockReturnValue({ ...page } as PageView);
  vi.mocked(wasHiddenSince).mockReturnValueOnce(true);
  wait.done();
  vi.advanceTimersByTime(20);
  expect(vi.mocked(report).mock.calls[0]?.[0].attributes).toMatchObject({
    finished: false,
    hidden: true,
  });
});

it("times a tab until its pictures have loaded, and drops the rest when another is picked", () => {
  const image = document.body.appendChild(document.createElement("img"));
  image.getBoundingClientRect = () => ({ top: 0, bottom: 50, width: 50 }) as DOMRect;
  const complete = vi.spyOn(image, "complete", "get").mockReturnValue(false);
  waitUntilQuiet("switch tab");
  vi.advanceTimersByTime(400);
  waitUntilQuiet("switch tab");
  vi.advanceTimersByTime(1000);
  complete.mockReturnValue(true);
  vi.advanceTimersByTime(1000);

  expect(waits()).toEqual([
    { name: "switch tab", ms: 400, finished: false },
    { name: "switch tab", ms: 1000, finished: true },
  ]);
});

function Picture({ url }: { url: string | null }) {
  useWait("open picture", url);
  return null;
}

it("ends a component's wait when nothing is waited for, and cuts it short for another", () => {
  const { rerender, unmount } = render(<Picture url="/a" />);
  vi.advanceTimersByTime(100);
  rerender(<Picture url="/b" />);
  vi.advanceTimersByTime(500);
  rerender(<Picture url={null} />);
  vi.advanceTimersByTime(20);
  rerender(<Picture url="/c" />);
  unmount();

  expect(waits()).toEqual([
    { name: "open picture", ms: 100, finished: false },
    { name: "open picture", ms: 500, finished: true },
    { name: "open picture", ms: 0, finished: false },
  ]);
});
