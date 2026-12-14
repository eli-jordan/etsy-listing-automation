import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useFonts } from "./assets";

interface Loading {
  resolve: (face: FontFace) => void;
  reject: (error: Error) => void;
}
let loads: Loading[];
const add = vi.fn();
const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
beforeEach(() => {
  loads = [];
  add.mockClear();
  Object.defineProperty(document, "fonts", { configurable: true, value: { add } });
  vi.stubGlobal(
    "FontFace",
    class {
      load() {
        return new Promise<FontFace>((resolve, reject) => loads.push({ resolve, reject }));
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
  else Reflect.deleteProperty(document, "fonts");
});

it("redraws simultaneous consumers after one font load and registers its face once", async () => {
  const fonts = [{ family: "Shared font", weight: 400 }];
  const first = renderHook(() => useFonts(fonts));
  const second = renderHook(() => useFonts(fonts));
  expect(loads).toHaveLength(1);
  const face = {} as FontFace;
  await act(async () => loads[0]?.resolve(face));
  await waitFor(() => expect(second.result.current).toBeGreaterThan(0));
  expect(first.result.current).toBeGreaterThan(0);
  expect(add).toHaveBeenCalledExactlyOnceWith(face);
  const later = renderHook(() => useFonts(fonts));
  await waitFor(() => expect(later.result.current).toBeGreaterThan(0));
  expect(loads).toHaveLength(1);
  expect(add).toHaveBeenCalledTimes(1);
});

it("keeps a pending load for remaining consumers when the first unmounts", async () => {
  const fonts = [{ family: "Unmounted font", weight: 700 }];
  const observed: number[] = [];
  const first = renderHook(() => {
    const version = useFonts(fonts);
    observed.push(version);
    return version;
  });
  const second = renderHook(() => useFonts(fonts));
  first.unmount();
  const before = [...observed];
  await act(async () => loads[0]?.resolve({} as FontFace));
  await waitFor(() => expect(second.result.current).toBeGreaterThan(0));
  expect(observed).toEqual(before);
  expect(loads).toHaveLength(1);
  expect(add).toHaveBeenCalledTimes(1);
});

it("falls back after failure and retries only on a later consumer", async () => {
  const fonts = [{ family: "Retry font", weight: 400 }];
  const first = renderHook(() => useFonts(fonts));
  await act(async () => loads[0]?.reject(new Error("offline")));
  expect(first.result.current).toBe(0);
  first.rerender();
  expect(loads).toHaveLength(1);
  first.unmount();
  const retry = renderHook(() => useFonts(fonts));
  expect(loads).toHaveLength(2);
  await act(async () => loads[1]?.resolve({} as FontFace));
  await waitFor(() => expect(retry.result.current).toBeGreaterThan(0));
  expect(add).toHaveBeenCalledTimes(1);
});
