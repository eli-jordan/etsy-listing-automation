import { client, dataOf } from "./client";
import { orRefusal, type Refusal } from "./refusal";
import type { components } from "./schema";

export type WorkspaceSettings = components["schemas"]["WorkspaceSettingsResponse"];
export type SettingsChanges = components["schemas"]["WorkspaceSettingsChanges"];
export type ProviderPreference = components["schemas"]["AiProviderSettings"];
export type SettingsOutcome = { kind: "saved"; settings: WorkspaceSettings } | Refusal;

export function getSettings(): Promise<WorkspaceSettings> {
  return dataOf(client.GET("/api/admin/settings"));
}

/** `changes` written over settings.yaml as it was at `revision`. */
export function saveSettings(revision: string, changes: SettingsChanges): Promise<SettingsOutcome> {
  const write = client.PATCH("/api/admin/settings", {
    params: { header: { "if-match": revision } },
    body: changes,
  });
  return orRefusal(dataOf(write).then((settings) => ({ kind: "saved", settings }) as const));
}

export type TemplatePositionLimits = WorkspaceSettings["template_positions"];
export type TemplatePositionImpact = components["schemas"]["TemplatePositionImpactResponse"];

export function getTemplatePositionImpact(
  limits: TemplatePositionLimits,
): Promise<TemplatePositionImpact> {
  const body = { limits };
  return dataOf(client.POST("/api/admin/settings/template-positions/impact", { body }));
}
