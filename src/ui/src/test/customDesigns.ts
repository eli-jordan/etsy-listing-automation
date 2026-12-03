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
  upscaler: { model: "realesrgan-x4plus" },
  print_files: { semi_transparent_limit: 0.025 },
  providers: ["kittl", "kie"],
  kittl_reserve_per_day: 10,
  messages: {
    proof: "common-copy/buyer-message-proof.md",
    "revised-proof": "common-copy/buyer-message-revised-proof.md",
    "extra-revised-proof": "common-copy/buyer-message-extra-revised-proof.md",
    "extra-revision-price": "common-copy/buyer-message-extra-revision-price.md",
    "photo-request": "common-copy/buyer-message-photo-request.md",
    reminder: "common-copy/buyer-message-reminder.md",
    "printing-notice": "common-copy/buyer-message-printing-notice.md",
  },
};

/** The settings response's custom designs fields, for a fixture that doesn't look at them. */
export const CUSTOM_DESIGNS_FIELDS = {
  custom_designs: CUSTOM_DESIGNS,
  custom_processing: { min_days: 3, max_days: 7 },
};
