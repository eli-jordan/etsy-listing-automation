import { api, dataOr, detailMessage, formBody } from "./client";
import type { components } from "./schema";

export type StagingDetail = components["schemas"]["StagingDetail"];
export type StagingRow = components["schemas"]["StagingRowDetail"];
export type StagingPatch = components["schemas"]["StagingPatch"];
export type StagingRefusal = components["schemas"]["StagingRefusal"];
export type BatchDetail = components["schemas"]["BatchDetail"];
export type BatchRow = components["schemas"]["BatchRowDetail"];
export type AiReadinessBlock = components["schemas"]["AiReadinessBlock"];
export type BatchIndexEntry = components["schemas"]["BatchIndexEntry"];
export type BatchStatus = BatchIndexEntry["status"];
export type ListingBatch = components["schemas"]["ListingBatch"];

export class BatchesApiError extends Error {}

const dataOf = dataOr(BatchesApiError);
const dataOrDetail = dataOr(BatchesApiError, { detail: true });

export class StagingRefused extends BatchesApiError {
  constructor(readonly refusal: StagingRefusal) {
    super(refusal.message);
  }
}

export async function stageDesigns(listingTemplate: string, files: File[]): Promise<StagingDetail> {
  const form = new FormData();
  form.append("listing_template", listingTemplate);
  for (const file of files) form.append("files", file, file.name);
  const { data, error, response } = await api.POST("/api/staging", { body: formBody(form) });
  if (data) return data;
  throw stagingFailure(response.status, error);
}

export async function stageIntoBatch(batchId: string, files: File[]): Promise<StagingDetail> {
  const form = new FormData();
  for (const file of files) form.append("files", file, file.name);
  const { data, error, response } = await api.POST("/api/batches/{batch_id}/staging", {
    params: { path: { batch_id: batchId } },
    body: formBody(form),
  });
  if (data) return data;
  throw stagingFailure(response.status, error);
}

function stagingFailure(status: number, error: unknown): BatchesApiError {
  const detail = (error as { detail?: unknown } | undefined)?.detail;
  if (status === 422 && typeof detail === "object" && detail !== null) {
    return new StagingRefused(detail as StagingRefusal);
  }
  return new BatchesApiError(detailMessage(error, "The designs could not be staged."));
}

export async function getStaging(id: string): Promise<StagingDetail> {
  return dataOrDetail(
    await api.GET("/api/staging/{session_id}", {
      params: { path: { session_id: id } },
    }),
    "This staging has gone.",
  );
}

export async function patchStaging(
  id: string,
  edit: Partial<StagingPatch>,
): Promise<StagingDetail> {
  return dataOrDetail(
    await api.PATCH("/api/staging/{session_id}", {
      params: { path: { session_id: id } },
      body: { names: edit.names ?? {}, remove: edit.remove ?? [], label: edit.label ?? null },
    }),
    "The change was not saved.",
  );
}

export async function cancelStaging(id: string): Promise<void> {
  const { response } = await api.DELETE("/api/staging/{session_id}", {
    params: { path: { session_id: id } },
  });
  if (response.status !== 204) throw new BatchesApiError("Staging could not be cancelled.");
}

export async function confirmStaging(id: string): Promise<BatchDetail> {
  return dataOrDetail(
    await api.POST("/api/staging/{session_id}/confirm", {
      params: { path: { session_id: id } },
    }),
    "The listings were not created.",
  );
}

export async function getBatch(id: string): Promise<BatchDetail> {
  return dataOrDetail(
    await api.GET("/api/batches/{batch_id}", {
      params: { path: { batch_id: id } },
    }),
    "No such batch.",
  );
}

export async function retryBatchRow(id: string, row: string): Promise<BatchDetail> {
  return dataOrDetail(
    await api.POST("/api/batches/{batch_id}/rows/{row}/retry", {
      params: { path: { batch_id: id, row } },
    }),
    "Retry failed.",
  );
}

const CONTROLS = {
  cancel: "/api/batches/{batch_id}/cancel",
  resume: "/api/batches/{batch_id}/resume",
  retry: "/api/batches/{batch_id}/retry",
} as const;

export async function controlBatch(
  id: string,
  action: keyof typeof CONTROLS,
): Promise<BatchDetail> {
  return dataOrDetail(
    await api.POST(CONTROLS[action], {
      params: { path: { batch_id: id } },
    }),
    "The batch did not change.",
  );
}

export function stagingThumbnailUrl(id: string, row: string): string {
  return `/api/staging/${encodeURIComponent(id)}/rows/${encodeURIComponent(row)}/thumbnail`;
}

export function batchRowThumbnailUrl(id: string, row: string): string {
  return `/api/batches/${encodeURIComponent(id)}/rows/${encodeURIComponent(row)}/thumbnail`;
}

export async function listBatches(): Promise<BatchIndexEntry[]> {
  return dataOf(await api.GET("/api/batches"), "Batches could not be loaded.");
}

export async function renameBatch(id: string, label: string): Promise<BatchDetail> {
  return dataOrDetail(
    await api.PATCH("/api/batches/{batch_id}", {
      params: { path: { batch_id: id } },
      body: { label },
    }),
    "The batch was not renamed.",
  );
}

export async function deleteBatch(id: string): Promise<void> {
  const { response } = await api.DELETE("/api/batches/{batch_id}", {
    params: { path: { batch_id: id } },
  });
  if (response.status !== 204) throw new BatchesApiError("The batch record was not deleted.");
}

export async function setReviewed(
  id: string,
  row: string,
  reviewed: boolean,
): Promise<BatchDetail> {
  return dataOrDetail(
    await api.PUT("/api/batches/{batch_id}/rows/{row}/reviewed", {
      params: { path: { batch_id: id, row } },
      body: { reviewed },
    }),
    "Reviewed was not changed.",
  );
}

export async function getListingBatch(name: string): Promise<ListingBatch | null> {
  const { data, error } = await api.GET("/api/listings/{name}/batch", {
    params: { path: { name } },
  });
  if (error)
    throw new BatchesApiError(detailMessage(error, "The listing's batch could not be read."));
  return data ?? null;
}
