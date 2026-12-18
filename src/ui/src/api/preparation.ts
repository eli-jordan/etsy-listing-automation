import type { components } from "./schema";
import { client, dataOf, withTuples } from "./client";
import { openEventStream, type EventStreamOptions } from "./sse";

export type Preparation = components["schemas"]["PreparationResponse"];
export type PreparationJob = components["schemas"]["PreparationJobResponse"];
export type MaskEdit = components["schemas"]["MaskEdit"];
export type MaskOperation = MaskEdit["operations"][number];
export type Runtime = components["schemas"]["MarigoldRuntimeResponse"];
export type PositionReadiness = components["schemas"]["PositionReadinessResponse"];
export function getPreparation(name: string, signal?: AbortSignal): Promise<Preparation> {
  return dataOf(
    client.GET("/api/templates/{name}/preparation", {
      cache: "no-store",
      params: { path: { name } },
      ...(signal ? { signal } : {}),
    }),
  );
}
export type MapReadiness = components["schemas"]["MapReadinessResponse"];
export function getMapReadiness(signal?: AbortSignal): Promise<Record<string, MapReadiness>> {
  return dataOf(
    client.GET("/api/preparation/readiness", { cache: "no-store", ...(signal ? { signal } : {}) }),
  );
}
export function prepareTemplate(
  body: components["schemas"]["CreatePreparationRequest"],
): Promise<PreparationJob> {
  return dataOf(client.POST("/api/preparation/jobs", { body }));
}
export function cancelPreparation(identity: string): Promise<PreparationJob> {
  return dataOf(
    client.DELETE("/api/preparation/jobs/{identity}", { params: { path: { identity } } }),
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
  const history =
    placementId === null
      ? client.GET("/api/templates/{name}/mask-history", {
          cache: "no-store",
          params: { path: { name } },
        })
      : client.GET("/api/templates/{name}/placements/{placement_id}/mask-history", {
          cache: "no-store",
          params: { path: { name, placement_id: placementId } },
        });
  return withTuples<MaskHistory>(await dataOf(history));
}
