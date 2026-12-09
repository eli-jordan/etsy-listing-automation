import { type Mock, vi } from "vitest";
import type { CreateRunRequest, RunDetail, RunSummary } from "../types";
import { fakeApi, refusal } from "./api";
import { runSummary } from "./helpers";

export interface FakeRuns {
  /** `GET /api/runs?…`: the newest run for the query, or `null` for none. */
  latest: Mock<(query: Record<string, string>) => Promise<RunSummary | null>>;
  /** `POST /api/runs`: the run started, or a refusal (`conflict` for one holding them). */
  create: Mock<(body: CreateRunRequest) => Promise<RunSummary | Response>>;
  /** `GET /api/runs/{id}`. */
  get: Mock<(id: string) => Promise<RunDetail | Response>>;
  /** `POST /api/runs/{id}/seen`. */
  seen: Mock<(id: string) => void>;
  /** `DELETE /api/runs/{id}`: false when the run had already finished (a 409). */
  cancel: Mock<(id: string) => Promise<boolean>>;
}

/**
 * A stand-in for the deploy runs server behind the fake server's `/api/runs` routes. Each
 * handle answers its route: no run, a start accepted as a queued plan, a cancel that succeeds.
 * A test makes a handle answer something else, or reads what it was asked.
 */
export function fakeRuns(): FakeRuns {
  const runs: FakeRuns = {
    latest: vi.fn(async () => null),
    create: vi.fn(async () => runSummary({ phase: "queued" })),
    get: vi.fn(async (id) => refusal(404, `no run ${id}`)),
    seen: vi.fn(),
    cancel: vi.fn(async () => true),
  };
  fakeApi()
    .on("GET", "/api/runs", async ({ query }) => {
      const run = await runs.latest(Object.fromEntries(query));
      return run ? [run] : [];
    })
    .on("POST", "/api/runs", ({ body }) => runs.create(body as CreateRunRequest))
    .on("GET", "/api/runs/{run_id}", ({ params }) => runs.get(params.run_id ?? ""))
    .on("POST", "/api/runs/{run_id}/seen", ({ params }) => {
      runs.seen(params.run_id ?? "");
      return new Response(null, { status: 204 });
    })
    .on("DELETE", "/api/runs/{run_id}", async ({ params }) =>
      (await runs.cancel(params.run_id ?? ""))
        ? new Response(null, { status: 204 })
        : refusal(409, "The run has already finished."),
    );
  return runs;
}

/** The server refusing a start because `activeRun` already holds the listings. */
export function conflict(activeRun: string): Response {
  return Response.json(
    { detail: "A deploy is already running for these listings.", active_run: activeRun },
    { status: 409 },
  );
}
