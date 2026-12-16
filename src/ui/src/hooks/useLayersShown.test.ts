import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLayersShown } from "./useLayersShown";

const asked: { src: string; onerror: () => void }[] = [];
beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      onerror = () => {};
      constructor() {
        asked.push(this);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const url = (version: string) =>
  `/api/listings/tee/scene-preview?template=flat&v=${version}&entry=e1&layers=1`;

it("shows the plain mockup once the layers can't be drawn, until the picture changes", () => {
  const { result, rerender } = renderHook(({ src }) => useLayersShown(src), {
    initialProps: { src: url("1") },
  });
  expect(result.current).toEqual({ src: url("1"), failed: false });

  act(() => asked[0]?.onerror());
  expect(result.current).toEqual({
    src: "/api/listings/tee/scene-preview?template=flat&v=1&entry=e1",
    failed: true,
  });

  rerender({ src: url("2") });
  expect(result.current).toEqual({ src: url("2"), failed: false });
  expect(asked.map(({ src }) => src)).toEqual([url("1"), url("2")]);
});

it("leaves a picture without layers alone", () => {
  const bare = "/api/listings/tee/scene-preview?template=flat&v=1";
  const { result } = renderHook(() => useLayersShown(bare));
  expect(result.current).toEqual({ src: bare, failed: false });
  expect(asked).toEqual([]);
});
