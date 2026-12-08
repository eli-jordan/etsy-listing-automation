import { api, detailMessage } from "./client";
import type { components } from "./schema";

export type PushOverview = components["schemas"]["PushOverview"];
export type PushDevice = components["schemas"]["PushDevice"];
export type PushDelivery = components["schemas"]["PushDelivery"];
export type PushSubscriptionBody = components["schemas"]["Subscription"];

export async function getPush(): Promise<PushOverview> {
  const { data, error } = await api.GET("/api/push");
  if (data) return data;
  throw new Error(detailMessage(error, "Could not read the notification devices"));
}

export async function addDevice(
  subscription: PushSubscriptionBody,
  name: string,
): Promise<PushDevice> {
  const { data, error } = await api.POST("/api/push/devices", { body: { subscription, name } });
  if (data) return data;
  throw new Error(detailMessage(error, "the server didn't keep this device"));
}

/** This browser's device, or null when the server doesn't know its subscription. */
export async function lookupDevice(endpoint: string): Promise<PushDevice | null> {
  const { data, response } = await api.POST("/api/push/devices/lookup", { body: { endpoint } });
  if (data) return data;
  if (response.status === 404) return null;
  throw new Error("Could not check this device");
}

export async function removeDevice(id: string): Promise<void> {
  const { error, response } = await api.DELETE("/api/push/devices/{device_id}", {
    params: { path: { device_id: id } },
  });
  if (response.ok || response.status === 404) return;
  throw new Error(detailMessage(error, "Could not remove the device"));
}

export async function sendTest(id: string): Promise<PushDelivery> {
  const { data, error } = await api.POST("/api/push/devices/{device_id}/test", {
    params: { path: { device_id: id } },
  });
  if (data) return data;
  throw new Error(detailMessage(error, "Could not send the test"));
}
