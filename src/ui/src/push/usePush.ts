import { useCallback, useEffect, useRef, useState } from "react";
import { client, dataOf } from "../api/client";
import type { operations } from "../api/schema";
import {
  devicePath,
  lookupDevice,
  type PushDelivery,
  type PushDevice,
  type PushSubscriptionBody,
  removeDevice,
} from "../api/push";
import {
  announcePushChanged,
  currentSubscription,
  deviceName,
  keyBytes,
  pushSupport,
  readyRegistration,
  showBadge,
} from "./support";
import { errorMessage } from "../errors";

/** The simulator's sample notifications, one of each kind (`core/push/samples.py`). */
export type SampleKind =
  operations["send_sample_api_push_devices__device_id__sample__kind__post"]["parameters"]["path"]["kind"];

export type PushState = "loading" | "unsupported" | "browser" | "denied" | "off" | "on";

/** What the server calls a device turned on from here (interactions, *Admin → Notifications*):
 * "iPhone", "Mac", "PC" and so on. */
function serverName(): string {
  const name = deviceName();
  return name === "device" ? "Device" : name;
}

/** This device's subscription as the server knows it: its id, or null after dropping a
 * subscription the server has forgotten (technical design, *Push module*). */
async function knownDevice(): Promise<string | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const known = await lookupDevice(subscription.endpoint);
  if (known) return known.id;
  await subscription.unsubscribe();
  return null;
}

async function subscribeAndSave(publicKey: Promise<string>): Promise<PushDevice> {
  const registration = await readyRegistration();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(await publicKey),
  });
  const body = { subscription: subscription.toJSON() as PushSubscriptionBody, name: serverName() };
  return dataOf(client.POST("/api/push/devices", { body }));
}

/** Push on this device, and the devices the server has. `devices: false` (the Dashboard's
 * card) asks the server nothing unless this is a Home Screen app that can subscribe. */
export function usePush({ devices: listDevices = true } = {}) {
  const [state, setState] = useState<PushState>(() => {
    const support = pushSupport();
    return support === "available" ? "loading" : support;
  });
  const [devices, setDevices] = useState<PushDevice[] | null>(null);
  const [thisDevice, setThisDevice] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const publicKey = useRef<Promise<string> | null>(null);

  const overview = useCallback(() => {
    const loaded = dataOf(client.GET("/api/push"));
    publicKey.current = loaded.then((push) => push.public_key);
    publicKey.current.catch(() => (publicKey.current = null));
    return loaded;
  }, []);

  useEffect(() => {
    let live = true;
    const available = pushSupport() === "available";
    if (listDevices || available)
      overview()
        .then((push) => live && setDevices(push.devices))
        .catch(() => live && setDevices([]));
    if (available)
      knownDevice()
        .then((id) => {
          if (!live) return;
          setThisDevice(id);
          setState(id ? "on" : "off");
        })
        .catch(() => live && setState("off"));
    return () => {
      live = false;
    };
  }, [listDevices, overview]);

  const subscribe = useCallback(async () => {
    try {
      const added = await subscribeAndSave(
        publicKey.current ?? overview().then((p) => p.public_key),
      );
      setThisDevice(added.id);
      setDevices((current) => [added, ...(current ?? []).filter((d) => d.id !== added.id)]);
      setState("on");
      announcePushChanged();
      return true;
    } catch (failure) {
      setState("off");
      setError(`Couldn't turn on notifications: ${errorMessage(failure)}`);
      return false;
    }
  }, [overview]);

  /** Must run inside the tap: the permission prompt is the first thing it does. */
  const turnOn = useCallback(async () => {
    setError("");
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") setState("denied");
      return permission === "granted" ? await subscribe() : false;
    } finally {
      setBusy(false);
    }
  }, [subscribe]);

  /** Re-reads the permission after the seller visited Settings. */
  const checkAgain = useCallback(async () => {
    if (Notification.permission === "denied") return;
    if (Notification.permission === "default") {
      setState("off");
      return;
    }
    setBusy(true);
    await subscribe();
    setBusy(false);
  }, [subscribe]);

  const forget = useCallback((id: string) => {
    setDevices((current) => (current ?? []).filter((d) => d.id !== id));
  }, []);

  const turnOff = useCallback(async () => {
    setError("");
    setBusy(true);
    try {
      await (await currentSubscription())?.unsubscribe();
      if (thisDevice) {
        await removeDevice(thisDevice);
        forget(thisDevice);
      }
      showBadge(0);
      setThisDevice(null);
      setState("off");
      announcePushChanged();
    } catch (failure) {
      setError(`Couldn't turn off notifications: ${errorMessage(failure)}`);
    } finally {
      setBusy(false);
    }
  }, [thisDevice, forget]);

  const test = useCallback(async (): Promise<PushDelivery | null> => {
    if (!thisDevice) return null;
    const delivery = await dataOf(
      client.POST("/api/push/devices/{device_id}/test", devicePath(thisDevice)),
    );
    if (delivery.gone) {
      forget(thisDevice);
      setThisDevice(null);
      setState("off");
    }
    return delivery;
  }, [thisDevice, forget]);

  /** A buyer simulator's made-up push of one kind, to this device alone. */
  const sample = useCallback(
    async (kind: SampleKind): Promise<PushDelivery | null> => {
      if (!thisDevice) return null;
      return dataOf(
        client.POST("/api/push/devices/{device_id}/sample/{kind}", {
          params: { path: { device_id: thisDevice, kind } },
        }),
      );
    },
    [thisDevice],
  );

  const remove = useCallback(
    async (id: string) => {
      await removeDevice(id);
      forget(id);
    },
    [forget],
  );

  return {
    state,
    devices,
    thisDevice,
    error,
    busy,
    turnOn,
    turnOff,
    checkAgain,
    test,
    sample,
    remove,
  };
}
