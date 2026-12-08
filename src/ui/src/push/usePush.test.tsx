import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as pushApi from "../api/push";
import { device, ENDPOINT, type FakePush, installPush } from "../test/push";
import { onPushChanged } from "./support";
import { usePush } from "./usePush";

let fake: FakePush | null = null;
const install = (options?: Parameters<typeof installPush>[0]) => {
  fake = installPush(options);
  return fake;
};

beforeEach(() => {
  vi.spyOn(pushApi, "getPush").mockResolvedValue({ public_key: "BKey", devices: [device()] });
  vi.spyOn(pushApi, "lookupDevice").mockResolvedValue(device());
  vi.spyOn(pushApi, "addDevice").mockResolvedValue(device({ id: "new" }));
  vi.spyOn(pushApi, "removeDevice").mockResolvedValue();
  vi.spyOn(pushApi, "sendTest").mockResolvedValue({
    ok: true,
    status: 201,
    gone: false,
    reason: "",
  });
});
afterEach(() => {
  fake?.uninstall();
  fake = null;
  vi.restoreAllMocks();
});

async function settled() {
  const hook = renderHook(() => usePush());
  await waitFor(() => expect(hook.result.current.state).not.toBe("loading"));
  return hook;
}

describe("the state of this device", () => {
  it("is unsupported on a desktop browser, which still lists the devices", async () => {
    install({ where: "desktop" });
    const { result } = await settled();
    expect(result.current.state).toBe("unsupported");
    await waitFor(() => expect(result.current.devices).toEqual([device()]));
  });

  it("is unsupported where jsdom has no push at all", async () => {
    const { result } = await settled();
    expect(result.current.state).toBe("unsupported");
  });

  it("is browser in iPhone Safari outside the Home Screen app", async () => {
    install({ where: "iphone-safari" });
    expect((await settled()).result.current.state).toBe("browser");
  });

  it("is off in the Home Screen app with no subscription", async () => {
    install();
    expect((await settled()).result.current.state).toBe("off");
  });

  it("is on when the server knows this subscription, naming this device", async () => {
    install({ permission: "granted", subscribed: true });
    const { result } = await settled();
    expect(result.current.state).toBe("on");
    expect(result.current.thisDevice).toBe("d1");
    expect(pushApi.lookupDevice).toHaveBeenCalledWith(ENDPOINT);
  });

  it("is off, unsubscribed here, when the server has forgotten the subscription", async () => {
    const push = install({ permission: "granted", subscribed: true });
    const unsubscribe = push.subscription?.unsubscribe;
    vi.mocked(pushApi.lookupDevice).mockResolvedValue(null);
    expect((await settled()).result.current.state).toBe("off");
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("is denied once permission was refused", async () => {
    install({ permission: "denied" });
    expect((await settled()).result.current.state).toBe("denied");
  });
});

describe("turning on", () => {
  it("asks inside the tap, subscribes with the server's key, saves, and announces it", async () => {
    const push = install();
    const changed = vi.fn();
    const stop = onPushChanged(changed);
    const { result } = await settled();

    let outcome: Promise<boolean> | undefined;
    act(() => {
      outcome = result.current.turnOn();
      // Asked before anything awaits: iOS refuses a prompt outside the tap.
      expect(push.requestPermission).toHaveBeenCalled();
    });
    await act(async () => expect(await outcome).toBe(true));

    expect(push.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    });
    expect(pushApi.addDevice).toHaveBeenCalledWith(
      { endpoint: ENDPOINT, keys: { p256dh: "p256", auth: "auth" } },
      "iPhone",
    );
    expect(result.current.state).toBe("on");
    expect(result.current.thisDevice).toBe("new");
    expect(result.current.devices?.[0]?.id).toBe("new");
    expect(changed).toHaveBeenCalled();
    stop();
  });

  it("shows the blocked state when permission is refused", async () => {
    const push = install();
    push.answer = "denied";
    const { result } = await settled();
    await act(async () => expect(await result.current.turnOn()).toBe(false));
    expect(result.current.state).toBe("denied");
    expect(push.subscribe).not.toHaveBeenCalled();
  });

  it("changes nothing when the alert is dismissed", async () => {
    const push = install();
    push.answer = "default";
    const { result } = await settled();
    await act(async () => expect(await result.current.turnOn()).toBe(false));
    expect(result.current.state).toBe("off");
    expect(result.current.error).toBe("");
  });

  it("says why when the server doesn't keep the device, and stays off", async () => {
    install();
    vi.mocked(pushApi.addDevice).mockRejectedValue(new Error("not an https origin"));
    const { result } = await settled();
    await act(async () => expect(await result.current.turnOn()).toBe(false));
    expect(result.current.state).toBe("off");
    expect(result.current.error).toBe("Couldn't turn on notifications: not an https origin");
  });

  it("Check again subscribes once Settings has allowed it", async () => {
    const push = install({ permission: "denied" });
    const { result } = await settled();
    push.permission = "granted";
    await act(async () => result.current.checkAgain());
    expect(push.requestPermission).not.toHaveBeenCalled();
    expect(result.current.state).toBe("on");
  });

  it("Check again keeps the steps while it is still blocked", async () => {
    install({ permission: "denied" });
    const { result } = await settled();
    await act(async () => result.current.checkAgain());
    expect(result.current.state).toBe("denied");
    expect(pushApi.addDevice).not.toHaveBeenCalled();
  });
});

describe("on a subscribed iPhone", () => {
  it("turns off: unsubscribes, forgets the device, clears the badge", async () => {
    const push = install({ permission: "granted", subscribed: true });
    const unsubscribe = push.subscription?.unsubscribe;
    const { result } = await settled();
    await act(async () => result.current.turnOff());
    expect(unsubscribe).toHaveBeenCalled();
    expect(pushApi.removeDevice).toHaveBeenCalledWith("d1");
    expect(push.clearAppBadge).toHaveBeenCalled();
    expect(result.current.state).toBe("off");
    expect(result.current.devices).toEqual([]);
  });

  it("sends a test to this device alone", async () => {
    install({ permission: "granted", subscribed: true });
    const { result } = await settled();
    await act(async () => expect((await result.current.test())?.ok).toBe(true));
    expect(pushApi.sendTest).toHaveBeenCalledExactlyOnceWith("d1");
  });

  it("reads as off when the test finds the subscription gone", async () => {
    install({ permission: "granted", subscribed: true });
    vi.mocked(pushApi.sendTest).mockResolvedValue({
      ok: false,
      status: 410,
      gone: true,
      reason: "Gone",
    });
    const { result } = await settled();
    await act(async () => {
      await result.current.test();
    });
    expect(result.current.state).toBe("off");
  });

  it("removes another device", async () => {
    install({ permission: "granted", subscribed: true });
    vi.mocked(pushApi.getPush).mockResolvedValue({
      public_key: "BKey",
      devices: [device(), device({ id: "old" })],
    });
    const { result } = await settled();
    await waitFor(() => expect(result.current.devices).toHaveLength(2));
    await act(async () => result.current.remove("old"));
    expect(pushApi.removeDevice).toHaveBeenCalledWith("old");
    expect(result.current.devices?.map((d) => d.id)).toEqual(["d1"]);
  });
});
