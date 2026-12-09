import { useSyncExternalStore } from "react";
import { client } from "./client";
import type { components } from "./schema";

export type AppConfig = components["schemas"]["AppConfig"];

export const ETSY_URL = "https://www.etsy.com";

let config: AppConfig = { etsy_url: ETSY_URL, simulator: false };
const listeners = new Set<() => void>();

function set(next: AppConfig) {
  config = next;
  for (const listener of listeners) listener();
}

/** Where the app's Etsy links point: Etsy itself, or a buyer simulator's pages. */
export const currentEtsyUrl = () => config.etsy_url;

/** The server's config, re-rendering when it arrives. */
export function useAppConfig(): AppConfig {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => config,
  );
}

/** Asks the server once at start-up; until it answers, and if it can't, links go to Etsy. */
export async function loadAppConfig(): Promise<void> {
  try {
    const { data } = await client.GET("/api/app-config");
    if (data) {
      const url = data.etsy_url.endsWith("/") ? data.etsy_url.slice(0, -1) : data.etsy_url;
      set({ ...data, etsy_url: url });
    }
  } catch {
    set({ etsy_url: ETSY_URL, simulator: false });
  }
}
