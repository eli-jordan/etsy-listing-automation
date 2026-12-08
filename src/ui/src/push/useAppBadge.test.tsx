import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { type FakePush, installPush } from "../test/push";
import { announcePushChanged } from "./support";
import { useAppBadge } from "./useAppBadge";

let fake: FakePush | null = null;
afterEach(() => {
  fake?.uninstall();
  fake = null;
});

it("follows the needs-you count on a subscribed iPhone, clearing it at 0", async () => {
  fake = installPush({ permission: "granted", subscribed: true });
  const { rerender } = renderHook(({ count }) => useAppBadge(count), {
    initialProps: { count: 4 as number | null },
  });
  await waitFor(() => expect(fake?.setAppBadge).toHaveBeenLastCalledWith(4));
  rerender({ count: 2 });
  await waitFor(() => expect(fake?.setAppBadge).toHaveBeenLastCalledWith(2));
  rerender({ count: 0 });
  await waitFor(() => expect(fake?.clearAppBadge).toHaveBeenCalled());
});

it("waits for the count to load rather than clearing the badge first", async () => {
  fake = installPush({ permission: "granted", subscribed: true });
  renderHook(() => useAppBadge(null));
  await act(async () => undefined);
  expect(fake.clearAppBadge).not.toHaveBeenCalled();
  expect(fake.setAppBadge).not.toHaveBeenCalled();
});

it("sets the badge when push turns on", async () => {
  fake = installPush({ permission: "granted" });
  renderHook(() => useAppBadge(3));
  await act(async () => undefined);
  expect(fake.setAppBadge).not.toHaveBeenCalled();
  await fake.subscribe();
  act(() => announcePushChanged());
  await waitFor(() => expect(fake?.setAppBadge).toHaveBeenCalledWith(3));
});

it("never touches the badge on the desktop", async () => {
  fake = installPush({ where: "desktop", permission: "granted", subscribed: true });
  renderHook(() => useAppBadge(5));
  await act(async () => undefined);
  expect(fake.setAppBadge).not.toHaveBeenCalled();
  expect(fake.clearAppBadge).not.toHaveBeenCalled();
});
