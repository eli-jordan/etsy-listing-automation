import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeApi } from "../test/api";
import { fakeListings, listingDetail } from "../test/listings";
import { viewHeader } from "../telemetry/session";
import { DEFERRED_PAGES } from "./deferredPages";
import { pageLoaded, prefetchPage, usePagePrefetch } from "./pagePrefetch";
import { useEditorDoc } from "./query";

const asked = () => fakeApi().taken.map(({ path }) => path);

beforeEach(() => {
  fakeApi().otherwise(() => ({}));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([
  ["/listings/moon-phases", "/api/listings/moon-phases"],
  ["/orders/4271093384", "/api/orders/4271093384"],
  ["/batches/b1", "/api/batches/b1"],
])(
  "loads what the page at %s shows, once while it is fresh and timed for no page",
  async (to, path) => {
    prefetchPage(to);
    expect(pageLoaded(to)).toBe(false);
    await waitFor(() => expect(pageLoaded(to)).toBe(true));
    prefetchPage(to);
    expect(asked()).toEqual([path]);
    const [header = ""] = Object.keys(viewHeader());
    expect(fakeApi().taken[0]?.headers.has(header)).toBe(false);
  },
);

it("asks for nothing a page without data of its own shows", () => {
  for (const to of ["/", "/listings", "/listings/new", "/batches/new", "/batches/staging/s1"])
    prefetchPage(to);
  expect(asked()).toEqual([]);
  expect(pageLoaded("/listings/new")).toBe(false);
});

it("loads a page's own code", () => {
  const load = vi.spyOn(DEFERRED_PAGES, "/pinterest").mockRejectedValue(new Error("offline"));
  prefetchPage("/pinterest");
  expect(load).toHaveBeenCalledOnce();
});

it("leaves the document of an editor that is open alone", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { getListing } = fakeListings();
  getListing.mockResolvedValue(listingDetail());
  const load = () => Promise.resolve(listingDetail());
  const { result } = renderHook(() => useEditorDoc(["listing-editor", "take-a-hike"], load));
  await waitFor(() => expect(result.current.data).toBeDefined());
  vi.advanceTimersByTime(60_000);
  prefetchPage("/listings/take-a-hike");
  expect(getListing).not.toHaveBeenCalled();
});

it("waits for a pause, and drops the page passed over", () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(() => usePagePrefetch(150));
  act(() => result.current.schedule("/orders/1"));
  vi.advanceTimersByTime(149);
  act(() => result.current.schedule("/orders/2"));
  vi.advanceTimersByTime(149);
  expect(asked()).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(asked()).toEqual(["/api/orders/2"]);
  act(() => result.current.schedule("/orders/3"));
  unmount();
  vi.advanceTimersByTime(1000);
  expect(asked()).toEqual(["/api/orders/2"]);
});
