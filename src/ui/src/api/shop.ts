import { api, dataOr } from "./client";
import { refusalOf } from "./refusal";
import type { components } from "./schema";

export type ShopSettings = components["schemas"]["ShopSettingsResponse"];
export type ShopChanges = components["schemas"]["ShopChanges"];
export type ShopConnections = components["schemas"]["ShopConnectionsResponse"];
export type ConnectionRow = components["schemas"]["ConnectionRowBody"];
export type ShopLookups = components["schemas"]["ShopLookupsResponse"];
export type ReturnPolicyTerms = components["schemas"]["ReturnPolicyTermsBody"];

export type ShopField = keyof ShopChanges;

export type SaveOutcome =
  | { kind: "saved"; shop: ShopSettings }
  | { kind: "stale"; message: string }
  | { kind: "refused"; message: string; fieldErrors: Partial<Record<ShopField, string>> };

export class ShopApiError extends Error {}

const dataOf = dataOr(ShopApiError);
const dataOrDetail = dataOr(ShopApiError, { detail: true });

/** shop.yaml's dotted keys back to the change names the page edits. */
function fieldOf(key: string): string {
  return key.replace(/^etsy\.listing_defaults\./, "").replace(/^(etsy|printify)\./, "");
}

export async function getShop(): Promise<ShopSettings> {
  return dataOrDetail(await api.GET("/api/admin/shop"), "could not read shop.yaml");
}

export async function saveShop(revision: string, changes: ShopChanges): Promise<SaveOutcome> {
  const { data, error } = await api.PATCH("/api/admin/shop", {
    body: { revision, changes },
  });
  if (data) return { kind: "saved", shop: data };
  const refusal = refusalOf(error);
  if (refusal?.kind === "stale") return refusal;
  if (refusal) {
    const fieldErrors = Object.fromEntries(
      Object.entries(refusal.fieldErrors).map(([key, message]) => [fieldOf(key), message]),
    );
    return { kind: "refused", message: refusal.message, fieldErrors };
  }
  throw new ShopApiError("could not save shop.yaml");
}

export async function getShopConnections(): Promise<ShopConnections> {
  return dataOf(await api.GET("/api/admin/shop/connections"), "could not read the connected shops");
}

export async function getShopLookups(): Promise<ShopLookups> {
  return dataOf(await api.GET("/api/admin/shop/lookups"), "could not look up the shop's lists");
}
