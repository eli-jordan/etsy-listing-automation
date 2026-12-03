import { api } from "./client";
import type { components } from "./schema";

export type T3ProjectStatus = components["schemas"]["T3ProjectStatus"];

function failure(error: unknown, fallback: string): Error {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  return new Error(typeof detail === "string" ? detail : fallback);
}

/** What the design runs' T3 project still needs, checked without writing. */
export async function getT3ProjectStatus(): Promise<T3ProjectStatus> {
  const { data, error } = await api.GET("/api/admin/settings/t3-project");
  if (data) return data;
  throw failure(error, "Could not check the T3 project");
}

/** Writes what the T3 project lacks and can be written, then answers what is still missing. */
export async function setUpT3Project(): Promise<T3ProjectStatus> {
  const { data, error } = await api.POST("/api/admin/settings/t3-project/set-up");
  if (data) return data;
  throw failure(error, "Could not set up the T3 project");
}
