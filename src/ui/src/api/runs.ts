import { api, dataOr, withTuples } from "./client";
import type { CreateRunRequest, RunDetail, RunSummary } from "../types";

export class RunsApiError extends Error {}

const dataOf = dataOr(RunsApiError);

export type CreateRunResult =
  { kind: "created"; run: RunSummary } | { kind: "conflict"; activeRun: string };

export async function createRun(body: CreateRunRequest): Promise<CreateRunResult> {
  const { data, error, response } = await api.POST("/api/runs", { body });
  if (response.status === 409) {
    const conflict = error as unknown as { active_run?: string } | undefined;
    if (conflict?.active_run) return { kind: "conflict", activeRun: conflict.active_run };
  }
  if (error || !data) throw new RunsApiError("could not start a run");
  return { kind: "created", run: data };
}

export async function currentRun(listing: string): Promise<RunSummary | null> {
  const data = dataOf(
    await api.GET("/api/runs", { params: { query: { listing } } }),
    `could not check runs for ${listing}`,
  );
  return data[0] ?? null;
}

export async function currentWorkspaceRun(): Promise<RunSummary | null> {
  const data = dataOf(
    await api.GET("/api/runs", {
      params: { query: { scope: "workspace" } },
    }),
    "could not check workspace runs",
  );
  return data[0] ?? null;
}

export async function currentBatchRun(batchId: string): Promise<RunSummary | null> {
  const data = dataOf(
    await api.GET("/api/runs", {
      params: { query: { scope: "batch", batch: batchId } },
    }),
    `could not check deploy runs for ${batchId}`,
  );
  return data[0] ?? null;
}

/** The run `result` names: the one created, or the one already holding its listings. */
export function runIdOf(result: CreateRunResult): string {
  return result.kind === "created" ? result.run.id : result.activeRun;
}

export async function getRun(id: string): Promise<RunDetail> {
  return withTuples<RunDetail>(
    dataOf(
      await api.GET("/api/runs/{run_id}", { params: { path: { run_id: id } } }),
      `could not load run ${id}`,
    ),
  );
}

export async function cancelRun(id: string): Promise<boolean> {
  const { error, response } = await api.DELETE("/api/runs/{run_id}", {
    params: { path: { run_id: id } },
  });
  if (response.status === 409) return false;
  if (error) throw new RunsApiError(`could not cancel run ${id}`);
  return true;
}

export async function markRunSeen(id: string): Promise<void> {
  const { error } = await api.POST("/api/runs/{run_id}/seen", { params: { path: { run_id: id } } });
  if (error) throw new RunsApiError(`could not mark run ${id} seen`);
}

export function runEventsUrl(id: string): string {
  return `/api/runs/${encodeURIComponent(id)}/events`;
}
