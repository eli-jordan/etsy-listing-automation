import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onRefresh, refreshNow, useRefreshable } from "./refresh";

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
  it("loads again when the window regains focus", () => {
    const load = vi.fn();
    listen(load);

    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));

    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loads again when the page becomes visible, as a Home Screen app resuming does", () => {
    const load = vi.fn();
    listen(load);

    becomeVisible();

    expect(load).toHaveBeenCalledTimes(1);
  });

  it("takes a focus right after the page became visible as the same return", () => {
    vi.useFakeTimers();
    const load = vi.fn();
    listen(load);

    becomeVisible();
    window.dispatchEvent(new Event("focus"));
    expect(load).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1500);
    window.dispatchEvent(new Event("focus"));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("stops loading once the listener is gone", () => {
    const load = vi.fn();
    const stop = listen(load);

    stop();
    window.dispatchEvent(new Event("focus"));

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
    await Promise.resolve();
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
});
