import type { PlanDTO, StagePlanDTO } from "../types";
import { stagePlan, type StagePlanOverrides } from "./helpers";

type StageName = StagePlanDTO["stage"];

/** `stagePlan`, named inside its overrides: `stage({ stage: "render", will_run: true })`. */
export function stage<Name extends StageName>(
  overrides: StagePlanOverrides<Name> & { stage: Name },
): Extract<StagePlanDTO, { stage: Name }> {
  const { stage: stageName, ...fields } = overrides;
  return stagePlan(stageName, fields as StagePlanOverrides<Name>);
}

/** A plan of `stagePlans` for listing `x`, live on Etsy as listing 1 unless `overrides` say. */
export function plan(stagePlans: StagePlanDTO[], overrides: Partial<PlanDTO> = {}): PlanDTO {
  const etsyListingId = overrides.etsy_listing_id === undefined ? 1 : overrides.etsy_listing_id;
  return {
    listing: "x",
    is_live: etsyListingId !== null,
    etsy_listing_id: etsyListingId,
    publishable: false,
    stage_plans: stagePlans,
    ...overrides,
  };
}
