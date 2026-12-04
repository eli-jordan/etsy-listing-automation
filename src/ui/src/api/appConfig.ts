import { api } from "./client";
import type { components } from "./schema";

export type AppConfig = components["schemas"]["AppConfig"];

export const ETSY_URL = "https://www.etsy.com";

let etsyUrl = ETSY_URL;

/** Where the app's Etsy links point: Etsy itself, or a buyer simulator's pages. */
export const currentEtsyUrl = () => etsyUrl;

/** Asks the server once at start-up; until it answers, and if it can't, links go to Etsy. */
export async function loadAppConfig(): Promise<void> {
  try {
    const { data } = await api.GET("/api/app-config");
    if (data) etsyUrl = data.etsy_url.endsWith("/") ? data.etsy_url.slice(0, -1) : data.etsy_url;
  } catch {
    etsyUrl = ETSY_URL;
  }
}
