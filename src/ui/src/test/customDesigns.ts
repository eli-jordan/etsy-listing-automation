import type { WorkspaceSettings } from "../api/workspaceSettings";

/** settings.yaml's `custom_designs:` defaults as the settings API answers them. */
export const CUSTOM_DESIGNS: WorkspaceSettings["custom_designs"] = {
  reply_within_hours: 24,
  print_anyway_after_hours: 48,
  free_revisions: 2,
  extra_revision_price: "5.50",
  processing_profile_id: null,
  design_runs: {
    max_concurrent: 10,
    timeout_minutes: 20,
    t3_project: null,
    provider: null,
    model: null,
    options: {},
  },
  budget: { max_generations: 8, max_spend: "0.60" },
  providers: ["kittl", "kie"],
  kittl_reserve_per_day: 10,
};

/** settings.yaml's `follow_ups:` defaults as the settings API answers them. */
export const FOLLOW_UPS = {
  shipped: { send: true, ref: null },
  delivered: { send: true, ref: null, after_days: 1 },
  review_request: { send: true, ref: null },
  signature: null,
};

/** settings.yaml's `notifications:` defaults as the settings API answers them. */
export const NOTIFICATIONS: WorkspaceSettings["notifications"] = {
  orders: true,
  follow_ups: true,
  alerts: true,
  pinterest: true,
  rollup: true,
  rollup_time: "10:00",
};

/** The settings response's custom designs, follow-ups and notifications fields, for a fixture
 * that doesn't look at them. */
export const CUSTOM_DESIGNS_FIELDS = {
  custom_designs: CUSTOM_DESIGNS,
  follow_ups: FOLLOW_UPS,
  notifications: NOTIFICATIONS,
  custom_processing: { min_days: 3, max_days: 7 },
};
