import { useState } from "react";
import { Callouts } from "../../../src/pages/deploy/Callouts";
import { buildComparison, type DriftedField } from "../../../src/pages/deploy/comparison";
import { ComparisonView } from "../../../src/pages/deploy/ComparisonView";
import type { PlanDTO } from "../../../src/types";
import { PageFrame } from "./_DriftPage";
import { builtPlan } from "./_builtPlan";
import { tileFor } from "./_tiles";

export const meta = {
  title: "D · Placement moved in Printify",
  viewport: "monitor",
  description:
    "Built: a pinned design placement moved in Printify, warned on and resolvable with Use Printify's placement.",
};

const pinned = { x: 0.5, y: 0.3, scale: 1, angle: 0 };
const printify = { x: 0.5, y: 0.3436757921309193, scale: 1, angle: 0 };
const pinnedLabel = "x 0.500, y 0.300, scale 1.000";
const printifyLabel = "x 0.500, y 0.344, scale 1.000";

const placementStage = {
  stage: "printify_product",
  snapshot: builtPlan.stage_plans[0]?.snapshot,
  drift: [
    {
      path: "placement.default",
      last_applied: pinned,
      live: printify,
      last_applied_label: pinnedLabel,
      live_label: printifyLabel,
    },
  ],
  outcome: {
    type: "work",
    reason: "the product differs from the listing",
    changes: [
      { kind: "field", path: "placement.default", before: printifyLabel, after: pinnedLabel },
    ],
    actions: [],
  },
};

const plan = {
  ...builtPlan,
  stage_plans: builtPlan.stage_plans.map((stagePlan) => {
    if (stagePlan.stage === "printify_product") return placementStage;
    if (stagePlan.stage === "etsy_listing") {
      return { ...stagePlan, drift: [], outcome: { type: "no_work", reason: "No changes" } };
    }
    return stagePlan;
  }),
} as unknown as PlanDTO;

const comparison = buildComparison(plan);

export default function Frame() {
  const [pinnedFromPrintify, setPinnedFromPrintify] = useState<DriftedField | null>(null);

  return (
    <PageFrame>
      <Callouts
        plan={plan}
        comparison={comparison}
        applied={false}
        onUsePrintifyPlacement={setPinnedFromPrintify}
      />
      {pinnedFromPrintify && (
        <p className="dv-note">
          Saved {pinnedFromPrintify.live} to printify_placement.
          {pinnedFromPrintify.placement?.designKey}; planning again…
        </p>
      )}
      <ComparisonView
        comparison={comparison}
        listing={{ name: "line-art-uluru", scene: null }}
        renderSnapshot={null}
        previewsRendered={new Set()}
        collapsed={false}
        etsyListingId={builtPlan.etsy_listing_id}
        imageUrlForRef={tileFor}
      />
    </PageFrame>
  );
}
