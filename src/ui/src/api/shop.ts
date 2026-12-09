import { client, dataOf } from "./client";
import { orRefusal, type Refusal } from "./refusal";
import type { components } from "./schema";

export type ShopSettings = components["schemas"]["ShopSettingsResponse"];
export type ShopChanges = components["schemas"]["ShopChanges"];
export type ShopConnections = components["schemas"]["ShopConnections"];
export type ConnectionRow = components["schemas"]["ConnectionRow"];
export type ShopLookups = components["schemas"]["ShopLookups"];
export type ReturnPolicyTerms = components["schemas"]["EtsyReturnPolicyDefaults-Input"];

export type ShopField = keyof ShopChanges;

export type SaveOutcome = { kind: "saved"; shop: ShopSettings } | Refusal;

export function getShop(): Promise<ShopSettings> {
  return dataOf(client.GET("/api/admin/shop"));
}

/** `changes` written over shop.yaml as it was at `revision`. */
export function saveShop(revision: string, changes: ShopChanges): Promise<SaveOutcome> {
  const write = client.PATCH("/api/admin/shop", {
    params: { header: { "if-match": revision } },
    body: changes,
  });
  return orRefusal(dataOf(write).then((shop) => ({ kind: "saved", shop }) as const));
}

export function getShopConnections(): Promise<ShopConnections> {
  return dataOf(client.GET("/api/admin/shop/connections"));
}

export function getShopLookups(): Promise<ShopLookups> {
  return dataOf(client.GET("/api/admin/shop/lookups"));
}
