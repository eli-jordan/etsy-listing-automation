import type { RunSummary } from "../../types";

/** The review page of run `id`, with `listing`'s drawer open when one is named. */
export function runReviewUrl(id: string, listing: string | null = null): string {
  const url = `/listings/deploy/${encodeURIComponent(id)}`;
  return listing === null ? url : `${url}?listing=${encodeURIComponent(listing)}`;
}

export interface ReviewRunAction {
  label: string;
  prefix: string;
}

export function reviewRunAction(run: RunSummary | null): ReviewRunAction | null {
  if (run === null) return null;
  if (!run.finished) {
    return {
      label: "View batch progress",
      prefix: run.kind === "apply" ? "Deploying…" : "Planning…",
    };
  }
  return run.seen ? null : unseenRunAction(run);
}

function unseenRunAction(run: RunSummary): ReviewRunAction | null {
  if (run.kind === "apply" && run.phase === "applied") {
    return { label: "View batch result", prefix: "Deployed ✓" };
  }
  if (run.kind === "apply" && run.phase === "stale") {
    return { label: "View batch result", prefix: "Deploy failed" };
  }
  if (run.phase === "ready") return { label: "View batch review", prefix: "Review ready" };
  if (run.phase === "failed") return { label: "View batch result", prefix: "Deploy failed" };
  return null;
}
