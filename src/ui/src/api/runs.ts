import { ApiError, client, dataOf, withTuples } from "./client";
import type { CreateRunRequest, RunDetail, RunSummary } from "../types";

/** Starts a run: its id, or the id of the run already holding these listings (a 409 naming
 * it), which the caller follows instead. */
export async function startRun(body: CreateRunRequest): Promise<string> {
  try {
    return (await dataOf(client.POST("/api/runs", { body }))).id;
  } catch (failure) {
    if (failure instanceof ApiError && failure.activeRun) return failure.activeRun;
    throw failure;
  }
}

type RunQuery = { listing: string } | { scope: "workspace" } | { scope: "batch"; batch: string };

/** The newest run for a listing, the workspace or a batch, if there is one. */
export async function latestRun(query: RunQuery): Promise<RunSummary | null> {
  const runs = await dataOf(client.GET("/api/runs", { params: { query } }));
  return runs[0] ?? null;
}

export function isReviewedScope(run: Pick<RunSummary, "scope">): boolean {
  return run.scope === "workspace" || run.scope === "batch";
}

export async function getRun(id: string): Promise<RunDetail> {
  return withTuples<RunDetail>(
    await dataOf(client.GET("/api/runs/{run_id}", { params: { path: { run_id: id } } })),
  );
}

export function runEventsUrl(id: string): string {
  return `/api/runs/${encodeURIComponent(id)}/events`;
}
