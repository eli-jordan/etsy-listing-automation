import { type Mock, vi } from "vitest";
import type {
  ModelCatalogs,
  TemplatePositionImpact,
  TemplatePositionLimits,
  WorkspaceSettings,
} from "../api/workspaceSettings";
import { type FakeApi, fakeApi } from "./api";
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

type Answer<T> = Promise<T | Response>;

export interface FakeSettings {
  /** `GET /api/admin/settings`. */
  getSettings: Mock<() => Answer<WorkspaceSettings>>;
  /** `GET /api/admin/settings/models`: empty catalogs unless a test gives some. */
  getModelCatalogs: Mock<(refresh: boolean) => Answer<ModelCatalogs>>;
  /** `POST /api/admin/settings/template-positions/impact`. */
  getTemplatePositionImpact: Mock<
    (limits: TemplatePositionLimits) => Answer<TemplatePositionImpact>
  >;
}

let made: { server: FakeApi; settings: FakeSettings } | null = null;

/**
 * A stand-in for the settings routes on the test's fake server, each answered by a handle a
 * test changes or reads: every default, empty model catalogs, and no template needing
 * inference unless a test says otherwise. One per test: every call in a test answers with the
 * same handles.
 */
export function fakeSettings(): FakeSettings {
  const server = fakeApi();
  if (made?.server === server) return made.settings;
  const fake: FakeSettings = {
    getSettings: vi.fn(async () => workspaceSettings()),
    getModelCatalogs: vi.fn(async () => ({ cache_seconds: 1800, providers: {} })),
    getTemplatePositionImpact: vi.fn(async () => ({
      outside: [],
      templates_needing_inference: [],
    })),
  };
  server
    .on("GET", "/api/admin/settings", () => fake.getSettings())
    .on("GET", "/api/admin/settings/models", ({ query }) =>
      fake.getModelCatalogs(query.get("refresh") === "true"),
    )
    .on("POST", "/api/admin/settings/template-positions/impact", ({ body }) =>
      fake.getTemplatePositionImpact((body as { limits: TemplatePositionLimits }).limits),
    );
  made = { server, settings: fake };
  return fake;
}

/** The settings API answering `settings`; the handles of `fakeSettings`. */
export function serveSettings(settings: WorkspaceSettings = workspaceSettings()): FakeSettings {
  const fake = fakeSettings();
  fake.getSettings.mockResolvedValue(settings);
  return fake;
}
