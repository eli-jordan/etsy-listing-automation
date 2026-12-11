import type { components } from "./api/schema";
import type { PhotoPx, PhotoQuad } from "./pixels";

export type Point = components["schemas"]["Point"];
/** Kittl's and Kie's balances as the newest design run saw them. */
export type ProviderBalances = components["schemas"]["ProviderBalances"];
/** What the design runs' T3 project still needs. */
export type T3ProjectStatus = components["schemas"]["T3ProjectStatus"];
export type BoundingBox = PhotoQuad;

/** From the API, never measured off the editor's downscaled image. `null`
 * where it is optional: no readable photo, so nothing to calibrate. */
export type PhotoSpace = [width: PhotoPx, height: PhotoPx];

export type DisplaceConfig = components["schemas"]["DisplaceConfig"];
export type ShadeConfig = components["schemas"]["ShadeConfig"];
export type ShadeBlend = ShadeConfig["blend"];

export type Placement = components["schemas"]["Placement"];

/** `Listing.design`: reserved base keys and colour keys, each a ref. Only
 * `on-light`/`on-dark` may be `null` -- a slot not filled yet (ADR-0053). */
export type DesignMap = Record<string, string | null>;

export type TemplateKind = "colour-matrix" | "multiple" | "single";
export type DesignSummary = components["schemas"]["DesignSummary"];

export type ColourReportRow = components["schemas"]["ColourAssignment"];

export type ColourMatrixTemplate = components["schemas"]["ColourMatrixTemplate"];
export type MultipleTemplate = components["schemas"]["MultipleTemplate"];
export type SingleTemplate = components["schemas"]["SingleTemplate"];

export type TemplateConfigState = ColourMatrixTemplate | MultipleTemplate | SingleTemplate;

export type TemplateSummary = components["schemas"]["TemplateSummary"];
export type TemplatePhoto = components["schemas"]["TemplatePhoto"];

export type SeoReadinessResponse = components["schemas"]["SeoReadinessResponse"];
export type ListingProposal = components["schemas"]["ListingProposal"];
export type ProposalChoices = components["schemas"]["ProposalChoices"];
export type ProposalResolution = components["schemas"]["ProposalResolution"];
export type ProposalResolutionPatch = components["schemas"]["ProposalResolutionPatch"];
export type SeoProposalSnapshot = components["schemas"]["SeoProposalSnapshot"];
export type SeoRationaleEntry = components["schemas"]["SeoRationaleEntry"];
export type SeoWarningEntry = components["schemas"]["SeoWarningEntry"];

export type AiRunSummary = components["schemas"]["AiRunSummary"];
export type AiRunDetail = components["schemas"]["AiRunDetail"];
export type AiRunPhase = AiRunSummary["phase"];
export type AiRunEvent = AiRunDetail["events"][number];
export type WorkflowStep = components["schemas"]["WorkflowStep"];
export type MarketSnapshot = components["schemas"]["MarketSnapshot"];
export type ScoredListing = components["schemas"]["ScoredListing"];
export type PhraseScore = components["schemas"]["PhraseScore"];

export type Issue = components["schemas"]["Issue"];
export type IssueTab = Issue["tab"];
export type ListingSummary = components["schemas"]["ListingSummary"];
/** Its `media` is the UI's {@link MediaEntry}: the listing-template editor shows a template's
 * mockups, which have no ids, through the same shape. */
export type ListingDetail = Omit<components["schemas"]["ListingDetail"], "media"> & {
  media: MediaEntry[];
};
export type ListingStatus = ListingSummary["status"];
export type GarmentProfileSummary = components["schemas"]["GarmentProfileSummary"];
export type PricingPlanSummary = components["schemas"]["PricingPlanSummary"];
export type ListingDesignSummary = components["schemas"]["ListingDesignSummary"];
export type WorkspaceSummary = components["schemas"]["WorkspaceSummary"];
export type MediaFileSummary = components["schemas"]["MediaFileSummary"];
export type CommonCopySummary = components["schemas"]["CommonCopySummary"];
export type CreateListingRequest = components["schemas"]["CreateListingRequest"];
export type EtsySectionSummary = components["schemas"]["EtsySectionSummary"];
export type EtsySectionsResponse = components["schemas"]["EtsySectionsResponse"];
/** A mockup in a listing's or a listing template's `media:`. The UI never makes an id: a
 * mockup it adds gets one when the listing is saved, and edits carry it through. */
export type TemplateMediaEntry = components["schemas"]["MockupChoice"] & {
  id?: string;
  overlays?: Overlay[];
};
export type Overlay = components["schemas"]["Polaroid"];
export type FileMediaEntry = components["schemas"]["FileMediaEntry"];
export type MediaEntry = TemplateMediaEntry | FileMediaEntry | string;

export type ListingTemplateSummary = components["schemas"]["ListingTemplateSummary"];
export type ListingTemplateDetail = components["schemas"]["ListingTemplateDetail"];
export type ListingTemplateSource = components["schemas"]["ListingTemplateSource"];
export type ListingTemplateSaveResult = components["schemas"]["ListingTemplateSaveResult"];

export type RunSummary =
  components["schemas"]["PlanRunSummary"] | components["schemas"]["ApplyRunSummary"];
export type RunDetail =
  components["schemas"]["PlanRunDetail"] | components["schemas"]["ApplyRunDetail"];
export type RunKind = RunSummary["kind"];
export type RunPhase = RunSummary["phase"];
export type CreateRunRequest =
  | components["schemas"]["ListingPlanRequest"]
  | components["schemas"]["WorkspacePlanRequest"]
  | components["schemas"]["BatchPlanRequest"]
  | components["schemas"]["ListingApplyRequest"]
  | components["schemas"]["WorkspaceApplyRequest"]
  | components["schemas"]["BatchApplyRequest"];
export type RunView = components["schemas"]["RunView"];
export type ListingRunView = components["schemas"]["ListingRunView"];
export type RunOverview = components["schemas"]["RunOverview"];
export type StageOverview = components["schemas"]["StageOverview"];
export type RunResult = components["schemas"]["RunResult"];
/** What one run event changed in its `RunView`: a run's event stream sends one per event,
 * the first carrying the whole view. */
export interface RunDelta {
  id: number;
  run: Partial<Omit<RunView, "listings">>;
  listings: Record<string, Partial<ListingRunView>>;
}

export type ActionDTO = components["schemas"]["ActionDTO"];
export type DriftDTO = components["schemas"]["DriftDTO"];
export type FieldChangeDTO = components["schemas"]["FieldChangeDTO"];
export type ListChangeDTO = components["schemas"]["ListChangeDTO"];
export type PriceChangeDTO = components["schemas"]["PriceChangeDTO"];
export type MediaChangeDTO = components["schemas"]["MediaChangeDTO"];
export type ChangeDTO = FieldChangeDTO | ListChangeDTO | PriceChangeDTO | MediaChangeDTO;
export type PlanDTO = components["schemas"]["PlanDTO"];
export type StagePlanDTO = PlanDTO["stage_plans"][number];

export function stageWillRun(stage: StagePlanDTO): boolean {
  return stage.outcome.type === "work";
}

export function stageBlocked(stage: StagePlanDTO): string | null {
  return stage.outcome.type === "blocked" ? stage.outcome.message : null;
}

export function stageReason(stage: StagePlanDTO): string | null {
  return stage.outcome.type === "work" ? stage.outcome.reason : null;
}

export function stageChanges(stage: StagePlanDTO): ChangeDTO[] {
  return stage.outcome.type === "work" ? stage.outcome.changes : [];
}

export function stageActions(stage: StagePlanDTO): ActionDTO[] {
  return stage.outcome.type === "work" ? stage.outcome.actions : [];
}

export const STAGE_LABELS: Record<string, string> = {
  render: "Render mockups",
  printify_product: "Printify product",
  publish: "Publish to Etsy",
  etsy_listing: "Etsy listing",
  etsy_media: "Etsy media",
  etsy_videos: "Etsy videos",
  retract: "Remove from Etsy",
  etsy_draft: "Etsy draft",
  etsy_inventory: "Sizes and prices",
  etsy_properties: "Attributes",
  etsy_personalization: "Buyer questions",
  etsy_activate: "Go live on Etsy",
};

export type RenderSceneSnapshot = components["schemas"]["RenderSceneSnapshot"];
export type RenderSnapshot = components["schemas"]["RenderSnapshot"];

export type ProductVariantSnapshot = components["schemas"]["ProductVariantSnapshot"];
export type ProductSnapshot = components["schemas"]["ProductSnapshot"];

export type BelowCostRow = components["schemas"]["BelowCostRow"];
export type PublishSnapshot = components["schemas"]["PublishSnapshot"];

export type EtsyListingFacts = components["schemas"]["EtsyListingFacts"];
export type EtsyListingSnapshot = components["schemas"]["EtsyListingSnapshot"];

export type DesiredImageSnapshot = components["schemas"]["DesiredImageSnapshot"];
export type LiveImageSnapshot = components["schemas"]["LiveImageSnapshot"];
export type EtsyMediaSnapshot = components["schemas"]["EtsyMediaSnapshot"];

export type DesiredVideoSnapshot = components["schemas"]["DesiredVideoSnapshot"];
export type LiveVideoSnapshot = components["schemas"]["LiveVideoSnapshot"];
export type EtsyVideosSnapshot = components["schemas"]["EtsyVideosSnapshot"];

export type PhotoWarpRenderer = components["schemas"]["PhotoWarpRenderer"];
export type PhotoWarpTemplate<T> = Omit<T, "renderer"> & { renderer: PhotoWarpRenderer };

export type Renderer =
  components["schemas"]["PhotoWarpRenderer"] | components["schemas"]["MarigoldRenderer"];
