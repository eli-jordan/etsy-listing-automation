import { act, render, screen } from "@testing-library/react";
import { Component, type ReactNode, Suspense } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lazyChunk } from "./lazyChunk";
import { type Deferred, deferred } from "./test/helpers";

const code = { Greeting: ({ name }: { name: string }) => <p>{`Hello ${name}`}</p> };

/** A chunk whose loads the test settles itself, in the order they were asked for. */
function chunk() {
  const asked: Deferred<typeof code>[] = [];
  const load = vi.fn(() => {
    const next = deferred<typeof code>();
    asked.push(next);
    return next.promise;
  });
  const lazy = lazyChunk(load);
  return { ...lazy, load, asked, Greeting: lazy.part((module) => module.Greeting) };
}

class Boundary extends Component<{ children: ReactNode }, { message: string }> {
  override state = { message: "" };
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message || this.props.children;
  }
}

const show = (part: ReactNode) =>
  render(
    <Boundary>
      <Suspense fallback="Loading">{part}</Suspense>
    </Boundary>,
  );

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("loads with the first need of it, waiting meanwhile", async () => {
  const { load, asked, Greeting } = chunk();
  expect(load).not.toHaveBeenCalled();
  show(<Greeting name="Rocky" />);
  expect(screen.getByText("Loading")).toBeVisible();
  await act(async () => asked[0]?.resolve(code));
  expect(screen.getByText("Hello Rocky")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(1);
});

it("shows at once, with no wait drawn, when it was loaded ahead", async () => {
  const { load, asked, ahead, Greeting } = chunk();
  ahead();
  await act(async () => asked[0]?.resolve(code));
  show(<Greeting name="Rocky" />);
  expect(screen.getByText("Hello Rocky")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(1);
});

it("joins a load already on its way", async () => {
  const { load, asked, ahead, Greeting } = chunk();
  ahead();
  show(<Greeting name="Rocky" />);
  await act(async () => asked[0]?.resolve(code));
  expect(screen.getByText("Hello Rocky")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(1);
});

it("tries again when it is needed after loading ahead failed", async () => {
  const { load, asked, ahead, Greeting } = chunk();
  ahead();
  await act(async () => asked[0]?.reject(new Error("offline")));
  show(<Greeting name="Rocky" />);
  await act(async () => asked[1]?.resolve(code));
  expect(screen.getByText("Hello Rocky")).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});

it("fails to the page's error screen when it can't be loaded, as any lazy component does", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { asked, Greeting } = chunk();
  show(<Greeting name="Rocky" />);
  await act(async () => asked[0]?.reject(new Error("no such file")));
  expect(screen.getByText("no such file")).toBeVisible();
});

it("loads when the page has been quiet for a while, unless the page has gone", async () => {
  const { load, whenQuiet } = chunk();
  whenQuiet()();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(load).not.toHaveBeenCalled();
  whenQuiet();
  expect(load).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(load).toHaveBeenCalledTimes(1);
});
