import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOST_HELD, useHeldPictures } from "./useHeldPictures";

/** Pictures whose decoding the test settles by hand. As in Chromium, one whose address is taken away
 * while it loads never does. */
let asked: string[];
let decoding: Map<string, { done: () => void; fail: () => void }>;

class FakePicture {
  fetchPriority = "auto";
  private address = "";
  get src() {
    return this.address;
  }
  set src(address: string) {
    this.address = address;
    if (address) asked.push(address);
  }
  decode() {
    return new Promise<void>((resolve, reject) => {
      decoding.set(this.address, { done: resolve, fail: () => reject(new Error("let go")) });
    });
  }
}

const settle = (url: string, how: "done" | "fail" = "done") =>
  act(async () => decoding.get(url)?.[how]());

function hold(urls: string[], limits?: Parameters<typeof useHeldPictures>[1]) {
  return renderHook((props: { urls: string[] | null }) => useHeldPictures(props.urls, limits), {
    initialProps: { urls: urls as string[] | null },
  });
}

beforeEach(() => {
  asked = [];
  decoding = new Map();
  vi.stubGlobal("Image", FakePicture);
});
afterEach(() => vi.unstubAllGlobals());

describe("useHeldPictures", () => {
  it("loads them in order, two at a time, past one that fails", async () => {
    hold(["/a", "/b", "/c", "/d"]);
    expect(asked).toEqual(["/a", "/b"]);

    await settle("/b", "fail");
    expect(asked).toEqual(["/a", "/b", "/c"]);
    await settle("/a");
    expect(asked).toEqual(["/a", "/b", "/c", "/d"]);
  });

  it("keeps the ones still wanted and lets go of the rest", async () => {
    const { rerender } = hold(["/a", "/b"]);
    await settle("/a");
    await settle("/b");

    rerender({ urls: ["/b", "/c"] });
    expect(asked).toEqual(["/a", "/b", "/c"]);

    rerender({ urls: ["/a", "/b"] });
    expect(asked).toEqual(["/a", "/b", "/c", "/a"]);
  });

  it("stops the loads nobody wants any more, so the next ones start at once", async () => {
    const { rerender } = hold(["/a", "/b", "/c"]);

    rerender({ urls: ["/x", "/y"] });
    await act(async () => {});

    expect(asked).toEqual(["/a", "/b", "/x", "/y"]);
  });

  it("still loads two at a time when one it let go of settles after all", async () => {
    const { rerender } = hold(["/a", "/b"]);
    rerender({ urls: ["/w", "/x", "/y", "/z"] });
    await settle("/a", "fail");
    expect(asked).toEqual(["/a", "/b", "/w", "/x"]);
  });

  it("holds a few at most", async () => {
    const urls = Array.from({ length: MOST_HELD + 3 }, (_, n) => `/${n}`);
    hold(urls);

    for (const url of urls) await settle(url);

    expect(asked).toEqual(urls.slice(0, MOST_HELD));
  });

  it("holds and loads at once as many as a page with small ones asks for", async () => {
    const urls = Array.from({ length: 14 }, (_, n) => `/${n}`);
    hold(urls, { most: 12, atOnce: 3 });
    expect(asked).toEqual(urls.slice(0, 3));

    for (const url of urls) await settle(url);

    expect(asked).toEqual(urls.slice(0, 12));
  });

  it("leaves everything as it is while the page can't say what comes next", async () => {
    const { rerender } = hold(["/a", "/b", "/c"]);
    await settle("/a");
    rerender({ urls: null });
    await settle("/b");
    await settle("/c");

    rerender({ urls: ["/a", "/b", "/c"] });
    expect(asked).toEqual(["/a", "/b", "/c"]);
  });

  it("says when every one has loaded or failed", async () => {
    const { result, rerender } = hold(["/a", "/b", "/c"]);
    await settle("/a");
    await settle("/b", "fail");
    expect(result.current).toBe(false);
    await settle("/c");
    expect(result.current).toBe(true);

    rerender({ urls: ["/c", "/d"] });
    expect(result.current).toBe(false);
    await settle("/d");
    expect(result.current).toBe(true);
    rerender({ urls: ["/d"] });
    expect(result.current).toBe(true);
  });
});
