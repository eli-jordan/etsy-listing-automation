import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findAiRun, openAiRunStream, startAiRun } from "./aiRuns";
import { ApiError } from "./client";
import type { AiRunSummary } from "../types";
import { fakeApi, refusal } from "../test/api";

/** `/api/ai/runs` (the implementation plan's Run contract), through the fake server, and, for
 * the event stream, a stubbed `fetch`. */

function summary(over: Partial<AiRunSummary> = {}): AiRunSummary {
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
    created_at: "2026-09-25T10:00:00Z",
    started_at: "2026-09-25T10:00:00Z",
    finished_at: null,
    waiting_for_backup: false,
    ...over,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("startAiRun", () => {
  it("posts the listing and whether to draft the brief, and returns the new run", async () => {
    const server = fakeApi().on("POST", "/api/ai/runs", () => summary());

    await expect(startAiRun("take-a-hike", true)).resolves.toEqual(summary());
    expect(server.taken[0]?.body).toEqual({ listing: "take-a-hike", draft_brief: true });
  });

  it("names the run already active for the listing, so the caller reattaches", async () => {
    fakeApi().on("POST", "/api/ai/runs", () =>
      Response.json({ detail: "already running", active_run: "run-0" }, { status: 409 }),
    );

    await expect(startAiRun("take-a-hike", false)).rejects.toMatchObject({
      status: 409,
      activeRun: "run-0",
    });
  });
});

describe("findAiRun", () => {
  it("returns the listing's current or latest run", async () => {
    const server = fakeApi().on("GET", "/api/ai/runs", () => summary());

    await expect(findAiRun("take-a-hike")).resolves.toEqual(summary());
    expect(server.taken[0]?.query.get("listing")).toBe("take-a-hike");
  });

  it("is null when the server remembers no run for the listing", async () => {
    fakeApi().on("GET", "/api/ai/runs", () => refusal(404, "no AI run"));

    await expect(findAiRun("take-a-hike")).resolves.toBeNull();
  });

  it("throws when the check itself fails", async () => {
    fakeApi().on("GET", "/api/ai/runs", () => refusal(500, "boom"));

    await expect(findAiRun("take-a-hike")).rejects.toEqual(new ApiError(500, "boom"));
  });
});

describe("openAiRunStream", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("replays the run's events from the start, in order", async () => {
    const frames =
      'id: 1\nevent: step\ndata: {"type":"step","seq":1,"id":"brief","state":"active"}\n\n' +
      'id: 2\nevent: phase\ndata: {"type":"phase","seq":2,"phase":"done","message":null}\n\n';
    fetchMock.mockResolvedValue(new Response(frames, { status: 200 }));
    const events: unknown[] = [];
    let done = false;

    openAiRunStream("run 1", {
      onEvent: (event) => events.push(event),
      onDone: () => {
        done = true;
      },
    });

    await vi.waitFor(() => expect(done).toBe(true));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/ai/runs/run%201/events");
    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty("Last-Event-ID");
    expect(events.map((e) => (e as { seq: number }).seq)).toEqual([1, 2]);
  });
});
