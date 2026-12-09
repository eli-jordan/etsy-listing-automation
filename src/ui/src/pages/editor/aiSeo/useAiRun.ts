import { useCallback, useEffect, useRef, useState } from "react";
import { findAiRun, openAiRunStream, startAiRun } from "../../../api/aiRuns";
import { ApiError, client } from "../../../api/client";
import { errorMessage } from "../../../errors";
import type { EventStreamHandle } from "../../../api/sse";
import type { ListingSave } from "../../../hooks/listingAutosave";
import { representative } from "../artwork";
import type {
  AiRunEvent,
  AiRunPhase,
  AiRunSummary,
  ListingDetail,
  MarketSnapshot,
  WorkflowStep,
} from "../../../types";

export type AiRunViewPhase = "idle" | "starting" | AiRunPhase;

export interface AiRun {
  phase: AiRunViewPhase;
  busy: boolean;
  steps: WorkflowStep[];
  queries: string[] | null;
  market: MarketSnapshot | null;
  message: string | null;
  startedAt: number | null;
  origin: AiRunSummary["origin"] | null;
  start: (options: { draftBrief: boolean; automatic?: boolean }) => void;
  cancel: () => void;
  follow: () => void;
  arm: () => void;
  autoNotice: boolean;
  dismissAutoNotice: () => void;
}

export interface AiRunHandlers {
  onBrief?: (text: string) => void;
  onProposal?: (event: Extract<AiRunEvent, { type: "proposal" }>, source: AiRunSummary) => void;
}

const LOST_STREAM = "Lost the connection to the AI run. Reload the page to see how it went.";
const START_FAILED = "Could not start AI Mode. Nothing changed.";

interface View {
  runId: string | null;
  phase: AiRunViewPhase;
  steps: WorkflowStep[];
  queries: string[] | null;
  market: MarketSnapshot | null;
  message: string | null;
  startedAt: number | null;
  origin: AiRunSummary["origin"] | null;
}

const IDLE: View = {
  runId: null,
  phase: "idle",
  steps: [],
  queries: null,
  market: null,
  message: null,
  startedAt: null,
  origin: null,
};

function viewOf(run: AiRunSummary): View {
  return {
    ...IDLE,
    runId: run.id,
    phase: run.phase,
    steps: run.steps,
    startedAt: run.started_at === null ? null : Date.parse(run.started_at),
    origin: run.origin,
  };
}

function isActivePhase(phase: AiRunViewPhase): boolean {
  return phase === "queued" || phase === "running";
}

function applyEvent(view: View, event: AiRunEvent): View {
  switch (event.type) {
    case "step": {
      const step: WorkflowStep = { id: event.id, state: event.state, detail: event.detail ?? null };
      const known = view.steps.some((s) => s.id === step.id);
      return {
        ...view,
        // A held run's first event is a step: the backup let it start, and
        // no summary arrives to say when, so it started now.
        ...(view.phase === "queued" ? { phase: "running" as const, startedAt: Date.now() } : {}),
        steps: known ? view.steps.map((s) => (s.id === step.id ? step : s)) : [...view.steps, step],
      };
    }
    case "queries":
      return { ...view, queries: event.queries };
    case "market":
      return { ...view, market: event.snapshot };
    case "phase":
      return { ...view, phase: event.phase, message: event.message ?? null };
    default:
      return view;
  }
}

export function useAiRun(
  detail: ListingDetail,
  save: ListingSave | undefined,
  handlers: AiRunHandlers = {},
): AiRun {
  const [view, setView] = useState<View>(IDLE);
  const [autoNotice, setAutoNotice] = useState(false);
  const stream = useRef<EventStreamHandle | null>(null);
  /** Answers and events for an older start or attach are dropped. */
  const generation = useRef(0);
  const armed = useRef<{ baseline: ListingSave | undefined } | null>(null);
  const latest = useRef({ detail, save, handlers, runId: view.runId });
  useEffect(() => {
    latest.current = { detail, save, handlers, runId: view.runId };
  });

  const attach = useCallback((run: AiRunSummary) => {
    stream.current?.close();
    const mine = ++generation.current;
    const live = isActivePhase(run.phase);
    setView(viewOf(run));
    stream.current = openAiRunStream(run.id, {
      onEvent: (event) => {
        if (mine !== generation.current) return;
        setView((current) => applyEvent(current, event));
        if (event.type === "brief" && event.written && live) {
          latest.current.handlers.onBrief?.(event.text);
        }
        if (event.type === "proposal") {
          latest.current.handlers.onProposal?.(event, run);
        }
      },
      onError: () => {
        if (mine !== generation.current) return;
        setView((current) =>
          isActivePhase(current.phase)
            ? { ...current, phase: "failed", message: LOST_STREAM }
            : current,
        );
      },
    });
  }, []);

  const start = useCallback(
    ({ draftBrief, automatic = false }: { draftBrief: boolean; automatic?: boolean }) => {
      const listing = latest.current.detail.name;
      if (listing === "") return;
      setAutoNotice(automatic);
      stream.current?.close();
      stream.current = null;
      const mine = ++generation.current;
      setView({ ...IDLE, phase: "starting" });
      const failed = (message: string) => {
        if (mine === generation.current) setView({ ...IDLE, phase: "failed", message });
      };
      startAiRun(listing, draftBrief)
        .then(
          async (run) => {
            if (mine !== generation.current) return;
            attach(run);
          },
          async (refused: unknown) => {
            if (mine !== generation.current) return;
            // A run already holds the listing: follow that one.
            if (!(refused instanceof ApiError && refused.activeRun)) {
              return failed(errorMessage(refused, START_FAILED));
            }
            const active = await findAiRun(listing);
            if (mine !== generation.current) return;
            if (active === null) failed(START_FAILED);
            else attach(active);
          },
        )
        .catch(() => failed(START_FAILED));
    },
    [attach],
  );

  const runId = view.runId;
  const running = isActivePhase(view.phase);
  const cancel = useCallback(() => {
    if (runId === null || !running) return;
    client.DELETE("/api/ai/runs/{run_id}", { params: { path: { run_id: runId } } }).catch(() => {});
  }, [runId, running]);

  const follow = useCallback(() => {
    const listing = latest.current.detail.name;
    if (listing === "") return;
    const mine = generation.current;
    findAiRun(listing)
      .then((run) => {
        if (run === null || run.phase !== "running" || mine !== generation.current) return;
        if (run.id !== latest.current.runId) attach(run);
      })
      .catch(() => {});
  }, [attach]);

  const arm = useCallback(() => {
    if (latest.current.detail.brief.trim() !== "") return;
    armed.current = { baseline: latest.current.save };
  }, []);

  const name = detail.name;
  const hasDesign = representative(detail.design) !== null;
  useEffect(() => {
    if (name === "" || !hasDesign) return;
    const mine = generation.current;
    let current = true;
    findAiRun(name)
      .then((run) => {
        if (current && run !== null && mine === generation.current) attach(run);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [name, hasDesign, attach]);

  const brief = detail.brief;
  const garmentProfile = detail.garment_profile;
  useEffect(() => {
    const pick = armed.current;
    if (pick === null || save === undefined || save === pick.baseline) return;
    pick.baseline = save;
    if (save.kind !== "saved") return;
    if (name === "" || !hasDesign || garmentProfile.trim() === "") return;
    armed.current = null;
    start({ draftBrief: brief.trim() === "", automatic: true });
  }, [save, name, hasDesign, garmentProfile, brief, start]);

  useEffect(() => () => stream.current?.close(), []);

  return {
    phase: view.phase,
    busy: view.phase === "starting" || isActivePhase(view.phase),
    steps: view.steps,
    queries: view.queries,
    market: view.market,
    message: view.message,
    startedAt: view.startedAt,
    origin: view.origin,
    start,
    cancel,
    follow,
    arm,
    autoNotice,
    dismissAutoNotice: () => setAutoNotice(false),
  };
}
