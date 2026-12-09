import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred } from "../test/helpers";
import { keepWhile, onRefresh, refreshNow, showAnswer, useData, useRefreshable } from "./query";

const stops: (() => void)[] = [];

function listen(load: () => unknown, options?: { page?: boolean }) {
  const stop = onRefresh(load, options);
  stops.push(stop);
  return stop;
}

function becomeVisible() {
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

describe("the refresh signal", () => {
  it("loads again when the window regains focus", async () => {
    const load = vi.fn();
    listen(load);

    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it("loads again when the page becomes visible, as a Home Screen app resuming does", async () => {
    const load = vi.fn();
    listen(load);

    becomeVisible();

    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  });

  it("takes a focus right after the page became visible as the same return", async () => {
    vi.useFakeTimers();
    const load = vi.fn();
    listen(load);

    becomeVisible();
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1500);
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stops loading once the listener is gone", async () => {
    const load = vi.fn();
    const stop = listen(load);

    stop();
    window.dispatchEvent(new Event("focus"));
    await act(async () => {});

    expect(load).not.toHaveBeenCalled();
  });

  it("settles a refresh only once every load has, failed ones included", async () => {
    let finish = () => {};
    const slow = new Promise<void>((resolve) => (finish = resolve));
    listen(() => slow);
    listen(() => Promise.reject(new Error("offline")));
    listen(() => {
      throw new Error("broken");
    });
    let settled = false;

    const refreshing = refreshNow().then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);

    finish();
    await refreshing;
    expect(settled).toBe(true);
  });

  it("makes a page refreshable only with data of its own, not the shell's", () => {
    const { result } = renderHook(() => useRefreshable());
    expect(result.current).toBe(false);

    act(() => {
      listen(vi.fn(), { page: false });
    });
    expect(result.current).toBe(false);

    let stopPage = () => {};
    act(() => {
      stopPage = listen(vi.fn());
    });
    expect(result.current).toBe(true);

    act(() => stopPage());
    expect(result.current).toBe(false);
  });

  it("loads a query again only when it asks for the signal", async () => {
    const quiet = vi.fn(() => Promise.resolve(1));
    const page = vi.fn(() => Promise.resolve(2));
    const { result } = renderHook(() => {
      useData({ queryKey: ["quiet"], queryFn: quiet });
      useData({ queryKey: ["page"], queryFn: page, meta: { refresh: "page" } });
      return useRefreshable();
    });
    await waitFor(() => expect(page).toHaveBeenCalledTimes(1));
    expect(result.current).toBe(true);

    await act(() => refreshNow());

    expect(quiet).toHaveBeenCalledTimes(1);
    expect(page).toHaveBeenCalledTimes(2);
  });
});

describe("keepWhile", () => {
  it("keeps the data on show while only what follows the prefix changes", async () => {
    const later = deferred<string>();
    const { result, rerender } = renderHook(
      ({ item, version, load }: { item: string; version: number; load: () => Promise<string> }) =>
        useData({
          queryKey: ["thing", item, version],
          queryFn: load,
          placeholderData: keepWhile(["thing", item]),
        }).data,
      { initialProps: { item: "tee", version: 1, load: () => Promise.resolve("tee 1") } },
    );
    await waitFor(() => expect(result.current).toBe("tee 1"));

    rerender({ item: "tee", version: 2, load: () => later.promise });
    expect(result.current).toBe("tee 1");

    rerender({ item: "shirt", version: 2, load: () => later.promise });
    expect(result.current).toBeUndefined();
  });
});

describe("showAnswer", () => {
  it("never lets a load already on its way put the old answer back", async () => {
    const stale = deferred<string>();
    const load = vi.fn().mockResolvedValueOnce("first").mockReturnValueOnce(stale.promise);
    const { result } = renderHook(() =>
      useData({ queryKey: ["answered"], queryFn: load, meta: { refresh: "page" } }),
    );
    await waitFor(() => expect(result.current.data).toBe("first"));
    void refreshNow();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    act(() => showAnswer(["answered"], "answered"));
    await act(async () => stale.resolve("stale"));

    expect(result.current.data).toBe("answered");
  });
});
