import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { batchPath } from "../api/batches";
import { client, dataOf } from "../api/client";
import { getRun, startRun } from "../api/runs";
import type { ListingSummary, RunDetail, RunView } from "../types";
import { BatchAggregateStages } from "./batchDeploy/BatchAggregateStages";
import { BatchListingDrawer } from "./batchDeploy/BatchListingDrawer";
import { BatchListingGroups } from "./batchDeploy/BatchListingGroups";
import {
  batchDeployState,
  type BatchDeployState,
  type BatchListingState,
} from "./batchDeploy/batchDeployState";
import {
  BatchResultCallout,
  FooterAction,
  ListingDeployActions,
  PlanningNote,
  ReviewSummary,
} from "./batchDeploy/BatchDeployPanels";
import {
  applyRequest,
  batchFooterMessage,
  exitPath,
  planRequest,
  scopeCopy,
  soleListing,
  type BatchStage,
} from "./batchDeploy/batchDeployView";
import { runReviewUrl } from "./batchDeploy/reviewRunAction";
import { useListingRemedies } from "./batchDeploy/useListingRemedies";
import { useIsPhone } from "../phone/usePhone";
import type { DriftedField } from "./deploy/comparison";
import type { Relink } from "./deploy/Callouts";
import { PublishDraftsToggle } from "./deploy/PublishDraftsToggle";
import { PLANNING } from "./deploy/ui";
import { initialRunView, mergeDelta } from "./deploy/deployState";
import { openRunStream, type RunStreamHandle } from "./deploy/runStream";
import { MARK_SEEN_GRACE_MS } from "./deploy/runPhases";

function formatGeneratedAt(value: string | null): string {
  if (value === null) return "";
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? ""
    : `Generated ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date)}`;
}

function renderSnapshotOf(listing: BatchListingState | null) {
  const plan = listing === null ? null : (listing.plan ?? listing.reviewedPlan);
  return plan?.stage_plans.find((stage) => stage.stage === "render")?.snapshot ?? null;
}

function reviewedListings(state: BatchDeployState): BatchListingState[] {
  return state.reviewedListingOrder
    .map((listing) => state.listings[listing])
    .filter((listing): listing is BatchListingState => listing?.reviewedPlan !== null);
}

/** What a review shows of `state`, with drafts published or not. */
function reviewFacts(state: BatchDeployState, publish: boolean) {
  const { overview, phase, applyStarted } = state;
  const { stage, previews } = overview;
  const work = publish ? overview.work_publishing : overview.work;
  const reviewing = phase === "ready" && !applyStarted;
  return {
    listings: reviewedListings(state),
    counts: overview.counts,
    stages: overview.stages,
    requiredPreviews: previews.required,
    readyPreviews: previews.ready,
    previewsReady: previews.ready === previews.required,
    goingLive: overview.going_live,
    runnableCount: work.listings,
    nothingToDo: work.nothing_to_do,
    result: overview.result,
    terminalApply: stage === "applied",
    applying: stage === "applying",
    planning: stage === "planning",
    reviewing,
    offerPublish: reviewing && overview.going_live.length > 0,
    stage,
    showReview: stage !== "review" || phase === "ready",
    showPlanningFailure: phase === "failed" && !applyStarted,
  };
}

type ReviewFacts = ReturnType<typeof reviewFacts>;

/** Whether a listing deploy's apply removed its listing: the refreshed listings leave it out. */
function listingGone(
  listing: string | null,
  facts: ReviewFacts,
  summaries: ReadonlyMap<string, ListingSummary> | null,
): boolean {
  return listing !== null && facts.terminalApply && summaries !== null && !summaries.has(listing);
}

/** The Etsy listing a listing deploy can open, unless its apply removed it. */
function etsyIdAfter(
  listing: string,
  gone: boolean,
  summaries: ReadonlyMap<string, ListingSummary> | null,
): number | null {
  return gone ? null : (summaries?.get(listing)?.etsy_listing_id ?? null);
}

/** The footer's apply or plan-again action for `facts`. */
function footerAction(
  facts: ReviewFacts,
  phase: BatchDeployState["phase"],
  applyPending: boolean,
): Omit<ComponentProps<typeof FooterAction>, "onPlanAgain" | "onApply"> {
  const { stage, nothingToDo, runnableCount, previewsReady } = facts;
  return {
    stage,
    planningFailed: facts.showPlanningFailure,
    planAgain: nothingToDo || phase === "cancelled",
    applyDisabled:
      applyPending || phase !== "ready" || runnableCount === 0 || !previewsReady || nothingToDo,
    runnableCount,
    previewsReady,
  };
}

/** The footer's sentence for `facts`. */
function footerMessage(facts: ReviewFacts, phase: BatchDeployState["phase"]): string {
  return batchFooterMessage({
    stage: facts.stage,
    result: facts.result,
    canApply: phase === "ready" && facts.runnableCount > 0,
    previewsReady: facts.previewsReady,
    readyPreviews: facts.readyPreviews,
    requiredPreviews: facts.requiredPreviews,
    nothingToDo: facts.nothingToDo,
  });
}

const DRAWER_MODES: Record<BatchStage, "applying" | "applied" | "review"> = {
  planning: "review",
  applying: "applying",
  applied: "applied",
  review: "review",
};

const INITIAL_STATE = batchDeployState(initialRunView);

/** What a phone's back link names: the page Back returns to. */
function phoneBackLabel(run: RunDetail | null, batchLabel: string | null, gone: boolean): string {
  if (run?.batch_id) return batchLabel || "Batch";
  const listing = soleListing(run);
  return listing === null || gone ? "Listings" : listing;
}

function BatchDeployBack({
  phoneLabel,
  back,
  onBack,
}: {
  phoneLabel: string;
  back: string;
  onBack: () => void;
}) {
  const isPhone = useIsPhone();
  if (isPhone) {
    return (
      <button
        type="button"
        className="page-head__crumb basis-full min-h-[40px] mt-[-8px] mx-0 mb-[-6px] p-0 [border:0] [background:none] [font-family:inherit] justify-start text-left"
        onClick={onBack}
      >
        {phoneLabel}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-secondary mr-1" onClick={onBack}>
        {back}
      </button>
      <span className="page-head__sep">/</span>
    </>
  );
}

function pageMeta(batchId: string | null, batchLabel: string | null, planTimestamp: string) {
  const label = batchId === null ? "" : (batchLabel ?? "");
  return [label, planTimestamp].filter((part) => part !== "").join(" · ");
}

/** Apply's bar. On a phone it sits on the tab bar, always in thumb reach: sticky rather than
 * fixed, so it rests in place at the end of the page and nothing below it is ever covered.
 * Two actions (after apply: Back and Open on Etsy) share its width under the sentence. */
const FOOT =
  "dv-foot flex flex-wrap gap-y-[10px] gap-x-[16px] items-center justify-end [&_p]:text-ink-soft [&_p]:text-md [&_p]:[margin:0_auto_0_0] [&_p]:max-w-[60ch] phone:bottom-[var(--phone-tabbar-h)] phone:z-20 phone:flex-nowrap phone:gap-3 phone:[&_p]:flex-[1_1_auto] phone:[&_p]:min-w-0 phone:[&_p]:text-sm phone:[&_p]:leading-[1.35] phone:[&_.btn]:flex-none phone:[&_.btn]:min-h-[46px] phone:[&_.btn]:justify-center phone:[&:has(>.btn+.btn)]:flex-wrap phone:[&:has(>.btn+.btn)_p]:basis-full phone:[&:has(>.btn+.btn)_.btn]:flex-[1_1_0] phone:[&:has(>.btn+.btn)_.btn]:min-w-0 phone:[&:has(>.btn+.btn)_.btn]:px-2";

/** The status line, publish choice and actions under a review, or in a listing deploy's drawer. */
function ReviewFoot({
  status,
  publish,
  inDrawer,
  message,
  listingActions,
  action,
}: {
  status: string;
  publish: ComponentProps<typeof PublishDraftsToggle> | false;
  inDrawer: boolean;
  message: string;
  listingActions: ComponentProps<typeof ListingDeployActions> | false;
  action: ComponentProps<typeof FooterAction>;
}) {
  return (
    <>
      {status !== "" && (
        <p className="app__status" role="status">
          {status}
        </p>
      )}
      {publish && <PublishDraftsToggle {...publish} />}
      <div
        className={
          inDrawer
            ? `${FOOT} phone:[background:none]`
            : `${FOOT} mt-2 pt-[14px] [border-top:1px_solid_var(--color-divider)] phone:sticky phone:mx-[calc(-1*var(--space-3))] phone:my-0 phone:py-[10px] phone:px-3 phone:[background:color-mix(in_srgb,var(--color-bg)_92%,transparent)] phone:[-webkit-backdrop-filter:saturate(1.4)_blur(14px)] phone:[backdrop-filter:saturate(1.4)_blur(14px)] [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-55`
        }
      >
        <p>{message}</p>
        {listingActions && <ListingDeployActions {...listingActions} />}
        <FooterAction {...action} />
      </div>
    </>
  );
}

export function BatchDeployPage() {
  const { runId = "" } = useParams<{ runId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [view, setView] = useState<RunView>(initialRunView);
  const state = useMemo(() => batchDeployState(view), [view]);
  const [summaries, setSummaries] = useState<ListingSummary[] | null>(null);
  const [selectedListing, setSelectedListing] = useState<string | null>(() =>
    searchParams.get("listing"),
  );
  const [status, setStatus] = useState("");
  const streamRef = useRef<RunStreamHandle | null>(null);
  const attachRef = useRef<(id: string) => void>(() => {});
  const activeRunRef = useRef<string | null>(null);
  const seenRef = useRef<string | null>(null);
  const applyStartRef = useRef<Promise<void> | null>(null);
  const leavingRef = useRef(false);
  const [applyPending, setApplyPending] = useState(false);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [publishChoice, setPublishChoice] = useState<{ run: string; publish: boolean } | null>(
    null,
  );

  const openStream = useCallback((id: string, lastEventId: number) => {
    streamRef.current?.close();
    streamRef.current = openRunStream(id, {
      lastEventId,
      onEvent: (delta) => {
        if (activeRunRef.current !== id) return;
        setView((current) => mergeDelta(current, delta));
      },
      onError: () => {
        if (activeRunRef.current !== id) return;
        setStatus("Connection lost. Reconnecting…");
        void attachRef.current(id);
      },
    });
  }, []);

  const attach = useCallback(
    async (id: string) => {
      try {
        const loaded = await getRun(id);
        if (activeRunRef.current !== id) return;
        setRun(loaded);
        setView(loaded.view);
        if (!loaded.finished) openStream(id, loaded.view.version);
        else streamRef.current?.close();
        setStatus("");
      } catch {
        if (activeRunRef.current === id) {
          setStatus("Could not load this batch run. Return to Listings and try again.");
        }
      }
    },
    [openStream],
  );

  useEffect(() => {
    attachRef.current = (id) => void attach(id);
  }, [attach]);

  useEffect(() => {
    activeRunRef.current = runId;
    seenRef.current = null;
    let current = true;
    void dataOf(client.GET("/api/listings"))
      .then((loaded) => {
        if (current) setSummaries(loaded);
      })
      .catch(() => {
        if (current) setStatus("Could not load listing details for this review.");
      });
    void Promise.resolve().then(() => attach(runId));
    return () => {
      current = false;
      if (activeRunRef.current === runId) activeRunRef.current = null;
      streamRef.current?.close();
    };
  }, [attach, runId]);

  useEffect(() => {
    if (
      run === null ||
      run.id !== runId ||
      run.seen ||
      seenRef.current === run.id ||
      !state.overview.finished
    ) {
      return;
    }
    const id = run.id;
    const markSeen = () => {
      if (leavingRef.current) return;
      seenRef.current = id;
      void client
        .POST("/api/runs/{run_id}/seen", { params: { path: { run_id: id } } })
        .catch(() => {});
    };

    if (state.overview.stage !== "applied") {
      markSeen();
      return;
    }
    const timer = window.setTimeout(markSeen, MARK_SEEN_GRACE_MS);
    return () => window.clearTimeout(timer);
  }, [run, runId, state]);

  useEffect(() => {
    if (state.overview.stage !== "applied") return;
    let current = true;
    void dataOf(client.GET("/api/listings"))
      .then((loaded) => {
        if (current) setSummaries(loaded);
      })
      .catch(() => {
        if (current) setStatus("Could not refresh listing statuses after the batch result.");
      });
    return () => {
      current = false;
    };
  }, [state]);

  // Until this URL's detail arrives, keep a previous route's plan out of the
  // approval surface; the detail replay resets the state itself.
  const shown = run?.id === runId ? run : null;
  const visibleState = shown === null ? INITIAL_STATE : state;
  const batchId = shown?.batch_id ?? null;
  const copy = scopeCopy(shown);
  const sole = soleListing(shown);

  useEffect(() => {
    if (batchId === null) return;
    let current = true;
    dataOf(client.GET("/api/batches/{batch_id}", batchPath(batchId)))
      .then((loaded) => {
        if (current) setBatchLabel(loaded.label);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [batchId]);
  const publishDrafts = publishChoice?.run === runId && publishChoice.publish;
  const facts = useMemo(
    () => reviewFacts(visibleState, publishDrafts),
    [visibleState, publishDrafts],
  );
  const { stage, nothingToDo } = facts;
  const summaryByName = useMemo(
    () => (summaries === null ? null : new Map(summaries.map((each) => [each.name, each]))),
    [summaries],
  );
  const selected = visibleState.listings[selectedListing ?? ""] ?? null;
  const soleGone = listingGone(sole, facts, summaryByName);
  const back = soleGone ? "← Back to listings" : copy.back;
  // A listing deploy keeps its drawer open across plan and apply runs.
  const drawerListing = sole === null ? null : selectedListing;

  /** Follows a created run, or the run already holding these listings. */
  function followCreatedRun(id: string) {
    navigate(runReviewUrl(id, drawerListing), { replace: true });
  }

  async function startFreshPlan() {
    try {
      followCreatedRun(await startRun(planRequest(shown)));
    } catch {
      setStatus(copy.planRefused);
    }
  }

  async function requestApply(plan: RunDetail, listingsToApply: BatchListingState[]) {
    try {
      const created = await startRun(
        applyRequest(plan, {
          listings: listingsToApply.map((listing) => listing.listing),
          expect: Object.fromEntries(
            listingsToApply.map((listing) => [listing.listing, listing.fingerprint as string]),
          ),
          publish: publishDrafts,
        }),
      );
      followCreatedRun(created);
    } catch {
      setStatus(copy.applyRefused);
    }
  }

  async function handleApply() {
    if (shown?.kind !== "plan" || visibleState.phase !== "ready" || !facts.previewsReady) return;
    const reviewed = reviewedListings(visibleState);
    const listingsToApply = reviewed.filter((listing) => listing.fingerprint !== null);
    if (listingsToApply.length !== reviewed.length) return;
    setSelectedListing(drawerListing);
    const pending = requestApply(shown, listingsToApply);
    applyStartRef.current = pending;
    setApplyPending(true);
    try {
      await pending;
    } finally {
      if (applyStartRef.current === pending) applyStartRef.current = null;
      setApplyPending(false);
    }
  }

  async function handleBack() {
    leavingRef.current = true;
    // Wait for the apply POST to register its run, not for the apply: a fast Back
    // would otherwise leave the old, already-seen plan's page offering it.
    await applyStartRef.current;
    if (shown?.kind === "plan" && visibleState.overview.stage === "planning") {
      await client
        .DELETE("/api/runs/{run_id}", { params: { path: { run_id: shown.id } } })
        .catch(() => {});
    }
    streamRef.current?.close();
    navigate(exitPath(shown, soleGone));
  }

  const remedies = useListingRemedies(startFreshPlan, setStatus);
  const phase = visibleState.phase;
  const planningNote = facts.planning ? (
    <PlanningNote
      title={copy.titles.planning}
      across={copy.across}
      heldForBackup={phase === "queued" && Boolean(shown?.waiting_for_backup)}
    />
  ) : null;
  const footInDrawer = drawerListing !== null;

  const foot = (
    <ReviewFoot
      status={status}
      publish={
        facts.offerPublish && {
          checked: publishDrafts,
          disabled: applyPending,
          onChange: (next: boolean) => setPublishChoice({ run: runId, publish: next }),
          goingLive: facts.goingLive,
          single: sole !== null,
        }
      }
      inDrawer={footInDrawer}
      message={footerMessage(facts, phase)}
      listingActions={
        sole !== null && {
          stage,
          planAgain: phase === "ready" && !nothingToDo,
          back,
          etsyListingId: etsyIdAfter(sole, soleGone, summaryByName),
          onPlanAgain: () => void startFreshPlan(),
          onBack: () => void handleBack(),
        }
      }
      action={{
        ...footerAction(facts, phase, applyPending),
        onPlanAgain: () => void startFreshPlan(),
        onApply: () => void handleApply(),
      }}
    />
  );

  return (
    <div className="editor batch-deploy-page grid gap-4 phone:overflow-x-clip">
      <div className="page-head">
        <BatchDeployBack
          phoneLabel={phoneBackLabel(shown, batchLabel, soleGone)}
          back={back}
          onBack={() => void handleBack()}
        />
        <h1 className="page-head__title">{copy.titles[stage]}</h1>
        <span className="page-head__meta">
          {pageMeta(batchId, batchLabel, formatGeneratedAt(visibleState.generatedAt))}
        </span>
      </div>

      {planningNote}

      {phase === "previewing" && (
        <div className={PLANNING} role="status">
          <span className="dv-spinner" aria-hidden="true" />
          <div>
            <h2>Rendering previews…</h2>
            <p>
              Preview images are being prepared for review. Apply stays disabled until they are
              ready.
            </p>
          </div>
        </div>
      )}

      {facts.showPlanningFailure && (
        <div className="dv-callout dv-callout--blocked" role="alert">
          <strong>Planning could not finish.</strong>
          <p>
            Plan again to retry the {copy.noun} read, or {copy.returnTo}.
          </p>
        </div>
      )}

      {facts.applying && (
        <div className="dv-callout dv-callout--drift" role="status">
          <strong>Applying reviewed changes.</strong>
          <p>Listings are updated one at a time and the run continues if one listing fails.</p>
        </div>
      )}

      {facts.terminalApply && <BatchResultCallout result={facts.result} />}

      {nothingToDo ? (
        <div
          className="dv-callout dv-callout--ok justify-between gap-3 [&_p]:[margin:var(--space-1)_0_0]"
          role="status"
        >
          <div>
            <strong>Everything is up to date.</strong>
            <p>The {copy.plan} found no changes to apply.</p>
          </div>
        </div>
      ) : (
        <>
          {facts.reviewing && (
            <ReviewSummary
              affected={facts.listings.length}
              counts={facts.counts}
              readyPreviews={facts.readyPreviews}
              requiredPreviews={facts.requiredPreviews}
            />
          )}

          {facts.showReview && (
            <>
              <BatchAggregateStages stages={facts.stages} onOpenListing={setSelectedListing} />
              <BatchListingGroups
                listings={Object.values(visibleState.listings)}
                onOpenListing={setSelectedListing}
              />
            </>
          )}
        </>
      )}

      {!footInDrawer && foot}

      <BatchListingDrawer
        open={selectedListing !== null}
        name={selectedListing}
        listing={selected}
        mode={DRAWER_MODES[stage]}
        renderSnapshot={renderSnapshotOf(selected)}
        pending={planningNote}
        {...(stage === "review" &&
          !applyPending && {
            onRelink: (choice: Relink) => void remedies.relink(selectedListing ?? "", choice),
            onUsePrintifyPlacement: (field: DriftedField) =>
              void remedies.pinPrintifyPlacement(selectedListing ?? "", field),
          })}
        footer={footInDrawer ? foot : null}
        onClose={() => setSelectedListing(null)}
      />
    </div>
  );
}
