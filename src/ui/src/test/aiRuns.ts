import { act } from "@testing-library/react";
import { type Mock, vi } from "vitest";
import * as aiRunsApi from "../api/aiRuns";
import type { AiRunStreamOptions } from "../api/aiRuns";
import type { AiRun } from "../pages/editor/aiSeo/useAiRun";
import { fakeApi, refusal } from "./api";
import type {
  AiRunEvent,
  AiRunSummary,
  ListingProposal,
  MarketSnapshot,
  ProposalResolutionPatch,
  WorkflowStep,
} from "../types";

/**
 * A stand-in for the AI runs server, behind the fake server's `/api/ai/runs` routes: no run is
 * remembered (a 404), a start is accepted, a cancel succeeds, and every event stream opened is
 * kept so a test can push events down it. `find`, `start` and `cancel` answer those routes: a
 * test makes one answer something else (a `Response` for a refusal), or reads what it was
 * asked. What a test
 * pushes is what the editor sees -- the same `step`/`brief`/`proposal`/
 * `phase` sequence `core/application/ai/runner.py` writes.
 *
 * It also stands in for the listing's market snapshot and cached proposal routes:
 * a `proposal` event pushed down a stream is cached first, exactly as the
 * runner writes the record before it announces it, and a resolution is
 * recorded on it -- or refused, as the server refuses one for a proposal
 * that has since been replaced.
 */

/** When {@link aiRunSummary}'s run was created, unless a test says otherwise:
 * fixed, so a start time read from it is a value a test can name. */
export const AI_RUN_CREATED_AT = "2026-09-25T10:00:00Z";

export function aiRunSummary(over: Partial<AiRunSummary> = {}): AiRunSummary {
  return {
    id: "run-1",
    listing: "take-a-hike",
    draft_brief: false,
    origin: "manual",
    phase: "running",
    steps: [
      { id: "brief", state: "skipped", detail: "You wrote the brief, so it was kept" },
      { id: "market", state: "pending", detail: null },
      { id: "seo", state: "pending", detail: null },
    ],
    created_at: AI_RUN_CREATED_AT,
    started_at: AI_RUN_CREATED_AT,
    finished_at: null,
    waiting_for_backup: false,
    ...over,
  };
}

export interface FakeStream {
  runId: string;
  options: AiRunStreamOptions;
  closed: boolean;
}

export interface FakeAiRuns {
  streams: FakeStream[];
  /** The most recently opened stream. */
  stream: () => FakeStream;
  /** Pushes events down the most recent stream, inside `act`. */
  emit: (...events: AiRunEvent[]) => void;
  /** Ends the most recent stream, as the server does after `phase`. */
  end: () => void;
  /** `GET /api/ai/runs?listing=`: the run, or `null` for none. */
  find: Mock<(listing: string) => Promise<AiRunSummary | null>>;
  /** `POST /api/ai/runs`: the run started, or a refusal. */
  start: Mock<
    (listing: string, options: { draftBrief: boolean }) => Promise<AiRunSummary | Response>
  >;
  /** `DELETE /api/ai/runs/{id}`: false when the run had already finished (a 409). */
  cancel: Mock<(runId: string) => Promise<boolean>>;
  /** `GET …/market`: no snapshot unless a test gives one. */
  market: Mock<(listing: string) => Promise<MarketSnapshot | null>>;
  /** The server's cached proposal: none unless a test or a `proposal` event
   * puts one there. */
  cached: { proposal: ListingProposal | null };
  /** `GET …/proposal`, answering {@link FakeAiRuns.cached}. */
  loadProposal: Mock<(name: string) => Promise<ListingProposal | null>>;
  /** `PATCH …/proposal/resolution`, recorded on {@link FakeAiRuns.cached}; `null` refuses it
   * as replaced (a 412). */
  resolveProposal: Mock<
    (name: string, patch: ProposalResolutionPatch) => Promise<ListingProposal | null>
  >;
}

export function fakeAiRuns(): FakeAiRuns {
  const streams: FakeStream[] = [];
  const find: FakeAiRuns["find"] = vi.fn(async () => null);
  const start: FakeAiRuns["start"] = vi.fn(async (listing, { draftBrief }) =>
    aiRunSummary({
      listing,
      draft_brief: draftBrief,
      steps: [
        draftBrief
          ? { id: "brief", state: "pending", detail: null }
          : { id: "brief", state: "skipped", detail: "You wrote the brief, so it was kept" },
        { id: "market", state: "pending", detail: null },
        { id: "seo", state: "pending", detail: null },
      ],
    }),
  );
  const cancel: FakeAiRuns["cancel"] = vi.fn(async () => true);
  fakeApi()
    .on("GET", "/api/ai/runs", async ({ query }) => {
      const run = await find(query.get("listing") ?? "");
      return run ?? refusal(404, "no AI run");
    })
    .on("POST", "/api/ai/runs", ({ body }) => {
      const { listing, draft_brief } = body as { listing: string; draft_brief: boolean };
      return start(listing, { draftBrief: draft_brief });
    })
    .on("DELETE", "/api/ai/runs/{run_id}", async ({ params }) =>
      (await cancel(params.run_id ?? ""))
        ? new Response(null, { status: 204 })
        : refusal(409, "The run has already finished."),
    );
  const market: FakeAiRuns["market"] = vi.fn(async () => null);
  const cached: FakeAiRuns["cached"] = { proposal: null };
  const loadProposal: FakeAiRuns["loadProposal"] = vi.fn(async () => cached.proposal);
  const resolveProposal: FakeAiRuns["resolveProposal"] = vi.fn(
    async (_name, { generated_at, ...sections }) => {
      const current = cached.proposal;
      if (current === null || current.generated_at !== generated_at) return null;
      const resolution = { ...current.resolution };
      for (const [key, value] of Object.entries(sections)) {
        if (value !== null && value !== undefined) {
          resolution[key as keyof typeof resolution] = value;
        }
      }
      cached.proposal = { ...current, resolution };
      return cached.proposal;
    },
  );
  const orMissing = (found: unknown) => found ?? refusal(404, "none yet");
  fakeApi()
    .on("GET", "/api/listings/{name}/market", async ({ params }) =>
      orMissing(await market(params.name ?? "")),
    )
    .on("GET", "/api/listings/{name}/proposal", async ({ params }) =>
      orMissing(await loadProposal(params.name ?? "")),
    )
    .on("PATCH", "/api/listings/{name}/proposal/resolution", async ({ params, body }) => {
      const resolved = await resolveProposal(params.name ?? "", body as ProposalResolutionPatch);
      return resolved ?? refusal(412, "The proposal was replaced.");
    });
  vi.spyOn(aiRunsApi, "openAiRunStream").mockImplementation((runId, options) => {
    const stream: FakeStream = { runId, options, closed: false };
    streams.push(stream);
    return {
      close: () => {
        stream.closed = true;
      },
    };
  });

  function stream(): FakeStream {
    const latest = streams.at(-1);
    if (latest === undefined) throw new Error("no AI run stream was opened");
    return latest;
  }

  return {
    streams,
    stream,
    emit: (...events) =>
      act(() => {
        for (const event of events) {
          if (event.type === "proposal") cached.proposal = proposalOf(event);
          stream().options.onEvent(event);
        }
      }),
    end: () => act(() => stream().options.onDone?.()),
    find,
    start,
    cancel,
    market,
    cached,
    loadProposal,
    resolveProposal,
  };
}

function proposalOf(event: Extract<AiRunEvent, { type: "proposal" }>): ListingProposal {
  const { proposal, resolution, snapshot, stale, generated_at, origin } = event;
  return { proposal, resolution, snapshot, stale, generated_at, origin };
}

/** A current proposal, every section still open. */
export function listingProposal(over: Partial<ListingProposal> = {}): ListingProposal {
  return {
    proposal: {
      titles: ["Title A", "Title B", "Title C"],
      tags: Array.from({ length: 20 }, (_, i) => `tag-${i}`),
      description_leads: ["Lead A", "Lead B", "Lead C"],
      rationale: [],
      warnings: [],
      observed_text: "",
    },
    snapshot: {
      brief: "A relaxed hiking tee.",
      product_type: "tee",
      etsy_category: "Graphic Tees",
      materials: ["ring-spun cotton"],
      colors: ["black"],
      garment_brand: "Comfort Colors",
      garment_model: "1717",
      garment_profile: "comfort-colors-1717",
      design: { default: "designs/take-a-hike.png" },
      design_content_hash: null,
    },
    generated_at: "2026-09-23T00:00:00Z",
    origin: "manual",
    resolution: { title: "pending", tags: "pending", lead: "pending" },
    stale: { is_stale: false, reasons: [] },
    ...over,
  };
}

let seq = 0;

/** A `step` event, numbered after the previous event any builder made. */
export function stepEvent(
  id: WorkflowStep["id"],
  state: WorkflowStep["state"],
  detail: string | null = null,
): AiRunEvent {
  return { type: "step", seq: ++seq, id, state, detail };
}

export function briefEvent(text: string, written = true): AiRunEvent {
  return { type: "brief", seq: ++seq, text, written };
}

export function queriesEvent(queries: string[]): AiRunEvent {
  return { type: "queries", seq: ++seq, queries };
}

/** A `market` event: research finished and its snapshot was saved. */
export function marketEvent(snapshot: MarketSnapshot): AiRunEvent {
  return { type: "market", seq: ++seq, snapshot };
}

export function proposalEvent(proposal: ListingProposal = listingProposal()): AiRunEvent {
  return { ...proposal, type: "proposal", seq: ++seq };
}

export function phaseEvent(
  phase: "done" | "failed" | "cancelled",
  message: string | null = null,
): AiRunEvent {
  return { type: "phase", seq: ++seq, phase, message };
}

/** An idle `useAiRun` result, for a component test that stubs `AiSeoMode`. */
export function aiRunStub(over: Partial<AiRun> = {}): AiRun {
  return {
    phase: "idle",
    busy: false,
    steps: [],
    queries: null,
    market: null,
    message: null,
    startedAt: null,
    origin: null,
    start: vi.fn(),
    cancel: vi.fn(),
    follow: vi.fn(),
    arm: vi.fn(),
    autoNotice: false,
    dismissAutoNotice: vi.fn(),
    ...over,
  };
}
