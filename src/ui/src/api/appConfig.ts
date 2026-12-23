import { useSyncExternalStore } from "react";
import { client } from "./client";
import type { components } from "./schema";

export type AppConfig = components["schemas"]["AppConfig"];

export const ETSY_URL = "https://www.etsy.com";

const UNKNOWN: AppConfig = { etsy_url: ETSY_URL, simulator: false, telemetry: false };

let config = UNKNOWN;
const listeners = new Set<() => void>();

function set(next: AppConfig) {
  config = next;
  for (const listener of listeners) listener();
}

/** Where the app's Etsy links point: Etsy itself, or a buyer simulator's pages. */
export const currentEtsyUrl = () => config.etsy_url;

/** A buyer simulator's server, whose orders exist only in its fake Etsy and Printify. */
export const onSimulator = () => config.simulator;

/** Whether the server records timings, so the browser's are worth sending. */
export const recordsTimings = () => config.telemetry;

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
    set(UNKNOWN);
  }
}
