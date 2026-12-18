import { type Mock, vi } from "vitest";
import type { SamplesPage } from "../api/samples";
import { fakeApi, refusal } from "./api";

type Answer<T> = Promise<T | Response>;

export interface FakeSamples {
  /** `GET /api/listings/{name}/samples`. */
  listSamples: Mock<(listing: string) => Answer<SamplesPage>>;
  /** `POST /api/listings/{name}/samples/runs`: **Generate** with its spending cap. */
  generateSamples: Mock<(listing: string, maxSpend: string) => Answer<SamplesPage>>;
  /** `DELETE /api/listings/{name}/samples/{sample}`. */
  removeSample: Mock<(listing: string, sample: string) => Answer<SamplesPage>>;
  /** `PUT /api/listings/{name}/samples/{sample}/preferred`. */
  preferProof: Mock<(listing: string, sample: string, proof: string) => Answer<SamplesPage>>;
}

let made: { server: object; samples: FakeSamples } | undefined;

/**
 * A stand-in for a listing's samples behind the fake server's routes, each a handle a test
 * changes or reads. Every handle answers a 404 until a test says otherwise. One per test:
 * every call in a test answers with the same handles.
 */
export function fakeSamples(): FakeSamples {
  const server = fakeApi();
  if (made?.server === server) return made.samples;
  const gone = async () => refusal(404, "no samples");
  const s: FakeSamples = {
    listSamples: vi.fn(gone),
    generateSamples: vi.fn(gone),
    removeSample: vi.fn(gone),
    preferProof: vi.fn(gone),
  };
  server
    .on("GET", "/api/listings/{name}/samples", ({ params }) => s.listSamples(params.name ?? ""))
    .on("POST", "/api/listings/{name}/samples/runs", ({ params, body }) =>
      s.generateSamples(params.name ?? "", (body as { max_spend: string }).max_spend),
    )
    .on("DELETE", "/api/listings/{name}/samples/{sample}", ({ params }) =>
      s.removeSample(params.name ?? "", params.sample ?? ""),
    )
    .on("PUT", "/api/listings/{name}/samples/{sample}/preferred", ({ params, body }) =>
      s.preferProof(params.name ?? "", params.sample ?? "", (body as { proof: string }).proof),
    );
  made = { server, samples: s };
  return s;
}
