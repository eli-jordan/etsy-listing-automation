import type { AlertTone } from "../../components/ui/Alert";
import type {
  CreateRunRequest,
  ListingRunView,
  RunOverview,
  RunResult,
  RunSummary,
} from "../../types";

export type BatchStage = RunOverview["stage"];

export const GROUP_LABELS: Record<ListingRunView["group"], string> = {
  add: "Add to Etsy",
  change: "Change on Etsy",
  remove: "Remove from Etsy",
  attention: "Needs attention",
};

export interface ScopeCopy {
  noun: string;
  plan: string;
  across: string;
  back: string;
  returnTo: string;
  planRefused: string;
  applyRefused: string;
  titles: Record<BatchStage, string>;
}

const SCOPE_COPY: Record<RunSummary["scope"], ScopeCopy> = {
  workspace: {
    noun: "workspace",
    plan: "all-listings plan",
    across: "across this workspace",
    back: "← Back to listings",
    returnTo: "return to Listings",
    planRefused: "Could not start a fresh workspace plan.",
    applyRefused: "Could not start the reviewed workspace apply.",
    titles: {
      planning: "Planning all listings…",
      applying: "Applying all changes…",
      applied: "Batch result",
      review: "Review all changes",
    },
  },
  batch: {
    noun: "batch",
    plan: "batch plan",
    across: "for the reviewed listings in this batch",
    back: "← Back to batch",
    returnTo: "return to the batch",
    planRefused:
      "Could not start a fresh batch plan. There may be no reviewed listings left to deploy.",
    applyRefused: "Could not start the reviewed batch apply.",
    titles: {
      planning: "Planning reviewed listings…",
      applying: "Applying reviewed changes…",
      applied: "Batch result",
      review: "Review batch changes",
    },
  },
  listings: {
    noun: "listing",
    plan: "plan",
    across: "for this listing",
    back: "← Back to editor",
    returnTo: "go back to the editor",
    planRefused: "Could not start a plan. Go back and try again.",
    applyRefused: "Could not start the apply. Try again.",
    titles: {
      planning: "Planning…",
      applying: "Applying…",
      applied: "Deploy result",
      review: "Deploy",
    },
  },
};

/** The words for `run`'s scope; a run not loaded yet reads as a workspace's. */
export function scopeCopy(run: RunSummary | null): ScopeCopy {
  return SCOPE_COPY[run?.scope ?? "workspace"];
}

/** The one listing a listing deploy shows, or null for a workspace or batch run. */
export function soleListing(run: RunSummary | null): string | null {
  return run?.scope === "listings" && run.listings.length === 1 ? (run.listings[0] ?? null) : null;
}

/** A fresh plan of what `run` planned: its listings, its batch, or the whole workspace. */
export function planRequest(run: RunSummary | null): CreateRunRequest {
  if (run?.scope === "listings") {
    return { kind: "plan", scope: "listings", listings: run.listings, publish: false };
  }
  return run?.batch_id
    ? { kind: "plan", scope: "batch", batch_id: run.batch_id, publish: false }
    : { kind: "plan", scope: "workspace", publish: false };
}

/** The apply of plan run `run`'s `target`; a workspace or batch apply must repeat its review. */
export function applyRequest(
  run: RunSummary,
  target: { listings: string[]; expect: Record<string, string>; publish: boolean },
): CreateRunRequest {
  if (run.scope === "listings") return { kind: "apply", scope: "listings", ...target };
  const reviewed = { ...target, reviewed_run_id: run.id };
  return run.batch_id
    ? { kind: "apply", scope: "batch", batch_id: run.batch_id, ...reviewed }
    : { kind: "apply", scope: "workspace", ...reviewed };
}

/** Where Back goes: the batch, the listing's editor (Listings once apply deleted it), or Listings. */
export function exitPath(run: RunSummary | null, listingGone: boolean): string {
  if (run?.batch_id) return `/batches/${encodeURIComponent(run.batch_id)}`;
  const listing = soleListing(run);
  return listing === null || listingGone ? "/listings" : `/listings/${encodeURIComponent(listing)}`;
}

export function resultNeedsAttention(result: RunResult): boolean {
  return result.partial || result.failed > 0 || result.stale > 0;
}

export function resultTone(result: RunResult): AlertTone {
  if (result.partial) return "info";
  return resultNeedsAttention(result) ? "danger" : "ok";
}

export function resultHeadline(result: RunResult): string {
  if (result.partial) return "Batch partially applied.";
  if (result.stale > 0) return "Some listings became stale.";
  if (result.failed > 0) return "Batch apply failed.";
  return "All planned work finished.";
}

export interface FooterFacts {
  stage: BatchStage;
  result: RunResult;
  canApply: boolean;
  previewsReady: boolean;
  readyPreviews: number;
  requiredPreviews: number;
  nothingToDo: boolean;
}

const APPLY_RUNS_THE_PLAN = "Apply runs exactly this plan, one listing at a time.";

export function batchFooterMessage(facts: FooterFacts): string {
  if (facts.stage === "applying") return APPLY_RUNS_THE_PLAN;
  if (facts.stage === "applied") {
    return resultNeedsAttention(facts.result)
      ? "Review the affected listings, then plan again for the remaining work."
      : "All planned work finished.";
  }
  if (facts.canApply) {
    if (facts.previewsReady) return APPLY_RUNS_THE_PLAN;
    return `Preview images before applying (${facts.readyPreviews} of ${facts.requiredPreviews})…`;
  }
  if (facts.result.blocked > 0) return "Resolve the blocked listings, then plan again.";
  return facts.nothingToDo
    ? "No remote changes were found."
    : "Apply unlocks once the reviewed previews are ready.";
}
