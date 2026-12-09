import { vi } from "vitest";
import * as settingsApi from "../api/workspaceSettings";
import type { WorkspaceSettings } from "../api/workspaceSettings";
import { CUSTOM_DESIGNS_FIELDS } from "./customDesigns";

/** settings.yaml's market-research weights' defaults. */
export const WEIGHTS = {
  reviews: 30,
  favourites_per_day: 30,
  search_rank: 20,
  views_per_day: 10,
  shop_sales: 5,
  shop_rating: 5,
};

/** Codex, Claude and Grok, all enabled. */
export const THREE_PROVIDERS: WorkspaceSettings["providers"] = [
  { name: "codex", enabled: true },
  { name: "claude", enabled: true },
  { name: "grok", enabled: true },
];

/** settings.yaml as the settings API answers it at revision s1: every default, Codex the one
 * provider, no backup. `over` names the fields a scenario depends on. */
export function workspaceSettings(over: Partial<WorkspaceSettings> = {}): WorkspaceSettings {
  return {
    revision: "s1",
    template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
    concurrency: 1,
    providers: [{ name: "codex", enabled: true }],
    weights: WEIGHTS,
    default_weights: WEIGHTS,
    step_limit_minutes: 5,
    run_limit_minutes: 20,
    ...CUSTOM_DESIGNS_FIELDS,
    ...over,
  };
}

/** The settings API answering `settings`, with empty model catalogs. Returns the
 * `getSettings` spy, for a test that answers differently later. */
export function serveSettings(settings: WorkspaceSettings = workspaceSettings()) {
  vi.spyOn(settingsApi, "getModelCatalogs").mockResolvedValue({
    cache_seconds: 1800,
    providers: {},
  });
  return vi.spyOn(settingsApi, "getSettings").mockResolvedValue(settings);
}
