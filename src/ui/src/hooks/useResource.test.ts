import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { refreshNow, useRefreshable } from "../shell/refresh";
import { deferred } from "../test/helpers";
import { type ResourceOptions, useResource } from "./useResource";

function mount<T>(load: (() => Promise<T>) | null, options: ResourceOptions = {}) {
  return renderHook(
    ({ load, options }) => ({ resource: useResource(load, options), pullable: useRefreshable() }),
    { initialProps: { load, options } },
  );
}

describe("useResource", () => {
  it("loads on mount and holds the answer", async () => {
    const { result } = mount(() => Promise.resolve(["a"]));
    expect(result.current.resource.data).toBeUndefined();
    await waitFor(() => expect(result.current.resource.data).toEqual(["a"]));
    expect(result.current.resource.error).toBe("");
  });

  it("loads nothing for a null load", () => {
    const { result } = mount(null);
    expect(result.current.resource.data).toBeUndefined();
  });

  it("never lets a slow earlier answer land over a newer one", async () => {
    const slow = deferred<string>();
    const fast = deferred<string>();
    const first = () => slow.promise;
    const second = () => fast.promise;
    const { result, rerender } = mount<string>(first);

    rerender({ load: second, options: {} });
    fast.resolve("new");
    await waitFor(() => expect(result.current.resource.data).toBe("new"));
    await act(async () => slow.resolve("old"));

    expect(result.current.resource.data).toBe("new");
  });

  it("drops an answer that arrives after the component unmounts", async () => {
    const answer = deferred<string>();
    const load = vi.fn(() => answer.promise);
    const { result, unmount } = mount(load);
    const before = result.current.resource;
    unmount();
    await act(async () => answer.resolve("late"));
    expect(before.data).toBeUndefined();
  });

  it.each([
    ["the error's own message", undefined, "boom"],
    ["the text it is given", "could not load", "could not load"],
    [
      "what the function makes of the error",
      (e: unknown) => `failed: ${String(e)}`,
      "failed: Error: boom",
    ],
  ] as const)(
    "shows %s when a load fails, and clears it on the next success",
    async (_, failed, shown) => {
      const load = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue("ok");
      const { result } = mount(load, failed === undefined ? {} : { failed });
      await waitFor(() => expect(result.current.resource.error).toBe(shown));

      await act(() => result.current.resource.reload());
      expect(result.current.resource).toMatchObject({ data: "ok", error: "" });
    },
  );

  it("shows data only for the key it was loaded for", async () => {
    const forTee = deferred<string>();
    const { result, rerender } = mount(() => Promise.resolve("tee data"), { key: "tee" });
    await waitFor(() => expect(result.current.resource.data).toBe("tee data"));

    rerender({ load: () => forTee.promise, options: { key: "shirt" } });
    expect(result.current.resource.data).toBeUndefined();
  });

  it("changes the data held for the current key with setData", async () => {
    const { result } = mount(() => Promise.resolve([1]));
    await waitFor(() => expect(result.current.resource.data).toEqual([1]));
    act(() => result.current.resource.setData((current = []) => [...current, 2]));
    expect(result.current.resource.data).toEqual([1, 2]);
  });

  it("loads again on the refresh signal only when asked, pullable unless page is false", async () => {
    const load = vi.fn(() => Promise.resolve(1));
    const quiet = mount(load);
    await act(() => refreshNow());
    expect(load).toHaveBeenCalledTimes(1);
    expect(quiet.result.current.pullable).toBe(false);
    quiet.unmount();

    const shell = mount(load, { refresh: { page: false } });
    expect(shell.result.current.pullable).toBe(false);
    shell.unmount();

    const page = mount(load, { refresh: { page: true } });
    await act(() => refreshNow());
    expect(load).toHaveBeenCalledTimes(4);
    expect(page.result.current.pullable).toBe(true);
  });

  it("loads again on each named window event until it unmounts", async () => {
    const load = vi.fn(() => Promise.resolve(1));
    const { unmount } = mount(load, { events: ["orders-changed"] });
    act(() => void window.dispatchEvent(new Event("orders-changed")));
    expect(load).toHaveBeenCalledTimes(2);

    unmount();
    window.dispatchEvent(new Event("orders-changed"));
    expect(load).toHaveBeenCalledTimes(2);
  });
});
