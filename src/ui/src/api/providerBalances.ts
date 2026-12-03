import { api } from "./client";
import type { components } from "./schema";

export type ProviderBalances = components["schemas"]["ProviderBalances"];

/** Kittl's and Kie's balances as the newest design run saw them. */
export async function getProviderBalances(): Promise<ProviderBalances> {
  const { data } = await api.GET("/api/admin/settings/provider-balances");
  if (data) return data;
  throw new Error("Could not read the provider balances");
}
