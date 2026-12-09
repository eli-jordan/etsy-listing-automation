import type { components } from "./schema";
import { api, dataOr, withTuples } from "./client";
import { openEventStream, type EventStreamOptions } from "./sse";

const dataOf = dataOr(Error);
export type Preparation = components["schemas"]["PreparationResponse"];
export type PreparationJob = components["schemas"]["PreparationJobResponse"];
export type MaskEdit = components["schemas"]["MaskEdit"];
export type MaskOperation = MaskEdit["operations"][number];
export type Runtime = components["schemas"]["MarigoldRuntimeResponse"];
export type PositionReadiness = components["schemas"]["PositionReadinessResponse"];
export async function getPreparation(name: string, signal?: AbortSignal): Promise<Preparation> {
  return dataOf(
    await api.GET("/api/templates/{name}/preparation", {
      cache: "no-store",
      params: { path: { name } },
      ...(signal ? { signal } : {}),
    }),
    "Could not read template map status. Try again.",
  );
}
export async function getRuntime(): Promise<Runtime> {
  return dataOf(await api.GET("/api/marigold/runtime"), "Could not check the Marigold runtime.");
}
export async function listPreparationJobs(): Promise<PreparationJob[]> {
  return dataOf(await api.GET("/api/preparation/jobs"), "Could not read the preparation queue.");
}
export async function prepareTemplate(
  body: components["schemas"]["CreatePreparationRequest"],
): Promise<PreparationJob> {
  const { data, error } = await api.POST("/api/preparation/jobs", { body });
  if (error || !data) {
    const detail: unknown = error?.detail;
    let message = "Preparation could not start. Try again.";
    if (typeof detail === "string") message = detail;
    else if (
      detail &&
      typeof detail === "object" &&
      "message" in detail &&
      typeof detail.message === "string"
    )
      message = detail.message;
    throw new Error(message);
  }
  return data;
}
export async function getPositionReadiness(name: string): Promise<PositionReadiness> {
  return dataOf(
    await api.GET("/api/templates/{name}/coverage", {
      cache: "no-store",
      params: { path: { name } },
    }),
    "Could not read whether this template is ready.",
  );
}
export async function queueCoverage(name: string): Promise<PreparationJob | null> {
  const { data, error } = await api.POST("/api/templates/{name}/coverage", {
    params: { path: { name } },
  });
  if (error) throw new Error("Could not start preparation. Try again.");
  return data ?? null;
}
export async function cancelPreparation(identity: string): Promise<PreparationJob> {
  return dataOf(
    await api.DELETE("/api/preparation/jobs/{identity}", {
      params: { path: { identity } },
    }),
    "Could not cancel preparation. Try again.",
  );
}
export type PreparationEvent =
  | components["schemas"]["Event"]
  | PreparationJob
  | components["schemas"]["PreparationResyncResponse"];
export function followPreparation(id: string, options: EventStreamOptions<PreparationEvent>) {
  return openEventStream(`/api/preparation/jobs/${encodeURIComponent(id)}/events`, options);
}
export function maskUrl(
  name: string,
  placementId: string | null,
  automatic = false,
  revision = "",
) {
  const placement = placementId === null ? "" : `/placements/${encodeURIComponent(placementId)}`;
  return `/api/templates/${encodeURIComponent(name)}${placement}/mask?source=${automatic ? "automatic" : "edited"}&revision=${encodeURIComponent(revision)}`;
}
export type MaskHistory = components["schemas"]["MaskHistoryResponse"];
export async function getMaskHistory(
  name: string,
  placementId: string | null,
): Promise<MaskHistory> {
  const result =
    placementId === null
      ? await api.GET("/api/templates/{name}/mask-history", {
          cache: "no-store",
          params: { path: { name } },
        })
      : await api.GET("/api/templates/{name}/placements/{placement_id}/mask-history", {
          cache: "no-store",
          params: { path: { name, placement_id: placementId } },
        });
  if (result.error || !result.data)
    throw new Error("Could not read brush history. Saved masks remain available.");
  return withTuples<MaskHistory>(result.data);
}
