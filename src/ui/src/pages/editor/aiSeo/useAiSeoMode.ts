import { useCallback, useEffect, useRef, useState } from "react";
import type { ListingSave } from "../../../hooks/listingAutosave";
import { client, dataOf } from "../../../api/client";
import type { ListingDetail, ListingProposal } from "../../../types";
import { representative } from "../artwork";
import { useProposalReview } from "./useProposalReview";
import { type AiRun, useAiRun } from "./useAiRun";
import type { MarketPanelState } from "../market/MarketListingsPanel";
import { useMarketPanel } from "../market/useMarketPanel";

export type AiSeoPhase = "idle" | "loading" | "failed";

export interface AiSeoMode {
  available: boolean;
  requirements: { label: string; ready: boolean }[];
  reason: string | null;
  phase: AiSeoPhase;
  proposal: ListingProposal | null;
  staleReason: string | null;
  generate: () => void;
  draftsBrief: boolean;
  cancel: () => void;
  failure: string | null;
  startedAt: number | null;
  /** Ask the server again: a custom listing's samples change outside `detail`. */
  recheck: () => void;
  run: AiRun;
  market: MarketPanelState | null;
  chooseTitle: (value: string) => void;
  rejectTitle: () => void;
  chooseLead: (value: string) => void;
  rejectLead: () => void;
  toggleTag: (tag: string) => void;
  acceptBestTags: () => void;
  closeTags: () => void;
}

/** How often the editor looks again while batch work or a deploy owns the listing. */
export const READINESS_POLL_MS = 3000;

interface RemoteReadiness {
  ready: boolean;
  reason: string | null;
  /** Whether the run has an image to look at: on a custom listing, a sample proof or the
   * style reference, which only the server can see. */
  hasDesign: boolean;
  batchPending: boolean;
  deploying: boolean;
}

const NOT_READY: RemoteReadiness = {
  ready: false,
  reason: null,
  hasDesign: false,
  batchPending: false,
  deploying: false,
};

interface DesignRequirement {
  label: string;
  ready: boolean;
  /** Only the server can tell, so the readiness check runs without it. */
  fromServer: boolean;
}

/** AI Mode's design requirement. A custom listing has no design file: its run looks at the
 * newest sample proof or the style reference, which the server finds. */
function designRequirement(detail: ListingDetail, serverHasDesign: boolean): DesignRequirement {
  if (detail.kind === "custom") {
    return { label: "A sample or style reference", ready: serverHasDesign, fromServer: true };
  }
  return {
    label: "Design selected",
    ready: representative(detail.design) !== null,
    fromServer: false,
  };
}

export function useAiSeoMode(
  detail: ListingDetail,
  onUpdate: (patch: Record<string, unknown>) => void,
  onFlush: () => void,
  save?: ListingSave,
  onAdopt?: (patch: Record<string, unknown>) => void,
): AiSeoMode {
  // Only what the endpoint answered. The prerequisites below come straight
  // from `detail`, so an edit the server has not seen yet disables the
  // control at once.
  const [remote, setRemote] = useState<RemoteReadiness>(NOT_READY);
  const { batchPending, deploying } = remote;
  const [poll, setPoll] = useState(0);
  const review = useProposalReview(detail, onUpdate, onFlush, save);
  const latestDetail = useRef(detail);
  const latestOnAdopt = useRef(onAdopt);
  useEffect(() => {
    latestDetail.current = detail;
    latestOnAdopt.current = onAdopt;
  });
  const onBrief = useCallback((text: string) => {
    if (latestDetail.current.brief.trim() !== "") return;
    latestOnAdopt.current?.({ brief: text });
  }, []);

  const run = useAiRun(detail, save, { onBrief, onProposal: review.onProposal });
  const market = useMarketPanel(detail.name, run);

  const design = designRequirement(detail, remote.hasDesign);
  const hasDesign = design.ready;
  const hasBrief = detail.brief.trim() !== "";
  const name = detail.name;
  // Checked before any network call. An empty brief is not one: the button
  // drafts it. A listing with no name or no design cannot have had a run.
  const prerequisitesMet = name !== "" && (design.fromServer || hasDesign);
  const saved = save === undefined || save.kind === "saved";
  const canCheck = prerequisitesMet && saved;

  useEffect(() => {
    if (!canCheck) return;
    let current = true;
    dataOf(client.GET("/api/listings/{name}/ai-seo/readiness", { params: { path: { name } } }))
      .then((response) => {
        if (current) {
          setRemote({
            ready: response.ready,
            reason: response.reason ?? null,
            hasDesign: response.has_design,
            batchPending: response.batch_pending,
            deploying: response.deploying,
          });
        }
      })
      .catch(() => {
        if (current) setRemote({ ...NOT_READY, reason: "Could not check AI setup." });
      });
    return () => {
      current = false;
    };
  }, [canCheck, name, detail.modified_at, save, poll]);

  const follow = run.follow;
  const refreshProposal = review.refresh;
  useEffect(() => {
    if (!batchPending && !deploying) return;
    const timer = setInterval(() => {
      if (batchPending) follow();
      setPoll((n) => n + 1);
      refreshProposal();
    }, READINESS_POLL_MS);
    return () => clearInterval(timer);
  }, [batchPending, deploying, follow, refreshProposal]);

  const ready = canCheck && remote.ready;
  const reason = canCheck && !ready ? (remote.reason ?? "Checking AI setup...") : null;
  const requirements = [
    { label: "Saved listing", ready: name !== "" && saved },
    { label: design.label, ready: hasDesign },
    { label: "SEO prompt and AI provider ready", ready },
  ];

  const recheck = useCallback(() => setPoll((n) => n + 1), []);
  const startRun = run.start;
  const generate = useCallback(
    () => startRun({ draftBrief: latestDetail.current.brief.trim() === "" }),
    [startRun],
  );
  const settledPhase = run.phase === "failed" ? "failed" : "idle";
  const phase: AiSeoPhase = run.busy ? "loading" : settledPhase;

  return {
    available: ready,
    requirements,
    reason,
    phase,
    proposal: review.proposal,
    staleReason: review.staleReason,
    generate,
    draftsBrief: !hasBrief,
    cancel: run.cancel,
    failure: run.phase === "failed" ? run.message : null,
    startedAt: run.startedAt,
    recheck,
    run,
    market,
    ...review.actions,
  };
}
