import { api, dataOr } from "./client";
import { type Refusal, refusalOf } from "./refusal";
import type { components } from "./schema";

export type ShopSettings = components["schemas"]["ShopSettingsResponse"];
export type ShopChanges = components["schemas"]["ShopChanges"];
export type ShopConnections = components["schemas"]["ShopConnections"];
export type ConnectionRow = components["schemas"]["ConnectionRow"];
export type ShopLookups = components["schemas"]["ShopLookups"];
export type ReturnPolicyTerms = components["schemas"]["EtsyReturnPolicyDefaults-Input"];

export type ShopField = keyof ShopChanges;

export type SaveOutcome = { kind: "saved"; shop: ShopSettings } | Refusal;

export class ShopApiError extends Error {}

const dataOf = dataOr(ShopApiError);
const dataOrDetail = dataOr(ShopApiError, { detail: true });

export async function getShop(): Promise<ShopSettings> {
  return dataOrDetail(await api.GET("/api/admin/shop"), "could not read shop.yaml");
}

export async function saveShop(revision: string, changes: ShopChanges): Promise<SaveOutcome> {
  const { data, error } = await api.PATCH("/api/admin/shop", {
    params: { header: { "if-match": revision } },
    body: changes,
  });
  if (data) return { kind: "saved", shop: data };
  const refusal = refusalOf(error);
  if (refusal) return refusal;
  throw new ShopApiError("could not save shop.yaml");
}

export async function getShopConnections(): Promise<ShopConnections> {
  return dataOf(await api.GET("/api/admin/shop/connections"), "could not read the connected shops");
}

export async function getShopLookups(): Promise<ShopLookups> {
  return dataOf(await api.GET("/api/admin/shop/lookups"), "could not look up the shop's lists");
}
