import { ApiError, client, dataOrNull } from "./client";
import type { components } from "./schema";

export type PushOverview = components["schemas"]["PushOverview"];
export type PushDevice = components["schemas"]["PushDevice"];
export type PushDelivery = components["schemas"]["PushDelivery"];
export type PushSubscriptionBody = components["schemas"]["Subscription"];

/** This browser's device, or null when the server doesn't know its subscription. */
export function lookupDevice(endpoint: string): Promise<PushDevice | null> {
  return dataOrNull(client.POST("/api/push/devices/lookup", { body: { endpoint } }));
}

/** Removes a device; one the server has already forgotten counts as removed. */
export async function removeDevice(id: string): Promise<void> {
  try {
    await client.DELETE("/api/push/devices/{device_id}", devicePath(id));
  } catch (failure) {
    if (!(failure instanceof ApiError && failure.status === 404)) throw failure;
  }
}

export const devicePath = (id: string) => ({ params: { path: { device_id: id } } });
