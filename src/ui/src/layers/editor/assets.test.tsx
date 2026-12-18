import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeApi, refusal } from "../../test/api";
import { pictureLoader, useFonts } from "./assets";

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

/** A browser's `Image` and object URLs, which jsdom lacks: each picture shows the blob it got. */
function fakePictures(): Blob[] {
  const shown: Blob[] = [];
  vi.stubGlobal(
    "Image",
    class {
      onload = () => undefined;
      set src(_: string) {
        queueMicrotask(() => this.onload());
      }
    },
  );
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL: (blob: Blob) => `blob:${shown.push(blob)}`,
      revokeObjectURL: () => undefined,
    }),
  );
  return shown;
}

const svg = () =>
  new Response('<svg width="32" height="32"></svg>', {
    headers: { "Content-Type": "image/svg+xml" },
  });

it("sizes whatever picture the server says is an SVG", async () => {
  const shown = fakePictures();
  fakeApi().on("GET", "/api/layer-picture", svg);

  await pictureLoader("shirt")("sticker:fluent/paw");

  const reader = new FileReader();
  reader.readAsText(shown[0] as Blob);
  await waitFor(() => expect(reader.result).not.toBeNull());
  expect(reader.result).toBe('<svg width="1024" height="1024"></svg>');
});

it("loads a value once, by the value alone, as the editor-sized copy, and the scene by its own address", async () => {
  fakePictures();
  const api = fakeApi().otherwise(() => new Response("png"));
  const load = pictureLoader("shirt", 3);

  await Promise.all([load("designs/old.png"), load("designs/old.png"), load("/api/scene?x=1")]);

  expect(api.taken.map(({ path, query }) => `${path}?${query.toString()}`)).toEqual([
    "/api/layer-picture?src=designs%2Fold.png&listing=shirt&editor=true&v=3",
    "/api/scene?x=1",
  ]);
});

it("fails for a picture the server can't find, and asks again next time", async () => {
  fakePictures();
  let gone = true;
  fakeApi().on("GET", "/api/layer-picture", () => (gone ? refusal(404, "gone") : svg()));
  const load = pictureLoader();

  await expect(load("common-media/a.png")).rejects.toThrow("Could not load");
  gone = false;
  await expect(load("common-media/a.png")).resolves.toBeDefined();
});
