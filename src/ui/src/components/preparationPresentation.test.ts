import { expect, it } from "vitest";
import { READY } from "../test/marigold";
import {
  activePreparationStep,
  preparationAction,
  prepareButtonLabel,
  mapStatusClass,
  STATUS_CHIP,
} from "./preparationPresentation";

it.each([
  ["loading_models", -1],
  ["normals", 0],
  ["lighting", 1],
  ["depth", 2],
  ["building_maps", 3],
  ["bake", 3],
  ["normals_depth", 0],
])("shows the active step for %s", (step, expected) => {
  expect(activePreparationStep(step)).toBe(expected);
});

it("prioritizes failed preparation over changed photos and ready maps", () => {
  expect(preparationAction(null)).toBe("prepare");
  expect(preparationAction(READY)).toBe("prepare_again");
  const changed = { ...READY, maps: { ...READY.maps, reason: "photo_changed" } };
  expect(preparationAction(changed)).toBe("prepare_again");
  expect(
    preparationAction({
      ...changed,
      latest_job: {
        id: "job",
        template: "tee",
        kind: "prepare",
        phase: "failed",
        step: "normals",
        elapsed: 1,
        placements_completed: 0,
        placements_total: 1,
        config_revision: "revision",
        error: "failed",
        last_event_sequence: 1,
        queue_position: null,
        waiting_for_backup: false,
        engine_version: "engine",
      },
    }),
  ).toBe("retry");
});

it.each([
  ["retry", true, "Retry preparation"],
  ["prepare_again", true, "Reset masks and prepare"],
  ["prepare_again", false, "Prepare again"],
  ["prepare", false, "Prepare template"],
] as const)("labels %s with photo recovery %s", (action, recovery, expected) => {
  expect(prepareButtonLabel(action, recovery)).toBe(expected);
});

it("tones the map status chip by its label", () => {
  expect(mapStatusClass("Ready")).toBe(STATUS_CHIP.ready);
  expect(mapStatusClass("Failed")).toBe(STATUS_CHIP.failed);
  expect(mapStatusClass("Preparing")).toBe(STATUS_CHIP.working);
});
