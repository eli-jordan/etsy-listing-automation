import { type Mock, vi } from "vitest";
import type {
  BatchDetail,
  BatchIndexEntry,
  ListingBatch,
  StagingDetail,
  StagingPatch,
} from "../api/batches";
import { fakeApi, refusal } from "./api";

type Answer<T> = Promise<T | Response>;

export interface FakeBatches {
  /** `GET /api/batches`. */
  listBatches: Mock<() => Answer<BatchIndexEntry[]>>;
  /** `GET /api/batches/{id}`. */
  getBatch: Mock<(id: string) => Answer<BatchDetail>>;
  /** `PATCH /api/batches/{id}`: a new label. */
  renameBatch: Mock<(id: string, label: string) => Answer<BatchDetail>>;
  /** `DELETE /api/batches/{id}`: the record goes (a 204), unless it answers a refusal. */
  deleteBatch: Mock<(id: string) => Promise<Response | undefined>>;
  /** `POST /api/batches/{id}/{action}`: cancel, resume or retry the batch. */
  controlBatch: Mock<(id: string, action: string) => Answer<BatchDetail>>;
  /** `POST /api/batches/{id}/rows/{row}/retry`. */
  retryBatchRow: Mock<(id: string, row: string) => Answer<BatchDetail>>;
  /** `PUT /api/batches/{id}/rows/{row}/reviewed`. */
  setReviewed: Mock<(id: string, row: string, reviewed: boolean) => Answer<BatchDetail>>;
  /** `PUT /api/batches/{id}/section`: every listing the batch made into one section. */
  setSection: Mock<(id: string, section: string | null) => Answer<BatchDetail>>;
  /** `GET /api/listings/{name}/batch`: the listing's batch, `null` when it is in none. */
  getListingBatch: Mock<(name: string) => Answer<ListingBatch | null>>;
  /** `GET /api/staging/{id}`. */
  getStaging: Mock<(id: string) => Answer<StagingDetail>>;
  /** `PATCH /api/staging/{id}`. */
  patchStaging: Mock<(id: string, body: StagingPatch) => Answer<StagingDetail>>;
  /** `DELETE /api/staging/{id}`: cancelled (a 204), unless it answers a refusal. */
  cancelStaging: Mock<(id: string) => Promise<Response | undefined>>;
  /** `POST /api/staging/{id}/confirm`: the batch it made or added to. */
  confirmStaging: Mock<(id: string) => Answer<BatchDetail>>;
}

const gone = (what: string) => async () => refusal(404, `no ${what}`);
const done = (out: Response | undefined) => out ?? new Response(null, { status: 204 });

/**
 * A stand-in for the batches and staging server behind the fake server's routes. Each handle
 * answers its route, by default a 404 for a read, the listing in no batch, and a delete or
 * cancel that succeeds. A test makes a handle answer something else, or a `refusal`, and reads
 * what it was asked, in the shape the client sent it.
 */
export function fakeBatches(): FakeBatches {
  const b: FakeBatches = {
    listBatches: vi.fn(async () => []),
    getBatch: vi.fn(gone("batch")),
    renameBatch: vi.fn(gone("batch")),
    deleteBatch: vi.fn(async () => undefined),
    controlBatch: vi.fn(gone("batch")),
    retryBatchRow: vi.fn(gone("batch")),
    setReviewed: vi.fn(gone("batch")),
    setSection: vi.fn(gone("batch")),
    getListingBatch: vi.fn(async () => null),
    getStaging: vi.fn(gone("staging")),
    patchStaging: vi.fn(gone("staging")),
    cancelStaging: vi.fn(async () => undefined),
    confirmStaging: vi.fn(gone("staging")),
  };
  const server = fakeApi();
  // First, so the row retry route (newer, so tried first) keeps its own requests.
  for (const action of ["cancel", "resume", "retry"] as const) {
    server.on("POST", `/api/batches/{batch_id}/${action}`, ({ params }) =>
      b.controlBatch(params.batch_id ?? "", action),
    );
  }
  server
    .on("GET", "/api/batches", () => b.listBatches())
    .on("GET", "/api/batches/{batch_id}", ({ params }) => b.getBatch(params.batch_id ?? ""))
    .on("PATCH", "/api/batches/{batch_id}", ({ params, body }) =>
      b.renameBatch(params.batch_id ?? "", (body as { label: string }).label),
    )
    .on("DELETE", "/api/batches/{batch_id}", async ({ params }) =>
      done(await b.deleteBatch(params.batch_id ?? "")),
    )
    .on("POST", "/api/batches/{batch_id}/rows/{row}/retry", ({ params }) =>
      b.retryBatchRow(params.batch_id ?? "", params.row ?? ""),
    )
    .on("PUT", "/api/batches/{batch_id}/rows/{row}/reviewed", ({ params, body }) =>
      b.setReviewed(
        params.batch_id ?? "",
        params.row ?? "",
        (body as { reviewed: boolean }).reviewed,
      ),
    )
    .on("PUT", "/api/batches/{batch_id}/section", ({ params, body }) =>
      b.setSection(params.batch_id ?? "", (body as { section: string | null }).section),
    )
    .on("GET", "/api/listings/{name}/batch", ({ params }) => b.getListingBatch(params.name ?? ""))
    .on("GET", "/api/staging/{session_id}", ({ params }) => b.getStaging(params.session_id ?? ""))
    .on("PATCH", "/api/staging/{session_id}", ({ params, body }) =>
      b.patchStaging(params.session_id ?? "", body as StagingPatch),
    )
    .on("DELETE", "/api/staging/{session_id}", async ({ params }) =>
      done(await b.cancelStaging(params.session_id ?? "")),
    )
    .on("POST", "/api/staging/{session_id}/confirm", ({ params }) =>
      b.confirmStaging(params.session_id ?? ""),
    );
  return b;
}

/** The server refusing an upload before staging, with what to do about it. */
export function stagingRefusal(detail: string, remedy: string): Response {
  return Response.json({ detail, remedy }, { status: 422 });
}
