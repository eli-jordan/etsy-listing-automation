import { expect, type Mock, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import { fakeApi } from "./api";
import type { ListingProposal, SeoReadinessResponse } from "../types";
import { type FakeAiRuns, phaseEvent, proposalEvent } from "./aiRuns";

/** The readiness endpoint's answer for the listing editor's AI Mode: ready unless a test says
 * otherwise. */
export function seoReadiness(over: Partial<SeoReadinessResponse> = {}): SeoReadinessResponse {
  return { ready: true, has_design: true, batch_pending: false, deploying: false, ...over };
}

/** A refusal from the readiness endpoint, giving `reason`. */
export function seoNotReady(
  reason: string,
  over: Partial<SeoReadinessResponse> = {},
): SeoReadinessResponse {
  return seoReadiness({ ready: false, reason, ...over });
}

/** The readiness route answering `answer`; the returned handler is called with each listing
 * asked about, and a test can make it answer something else. */
export function mockSeoReadiness(
  answer: SeoReadinessResponse = seoReadiness(),
): Mock<(name: string) => Promise<SeoReadinessResponse>> {
  const readiness = vi.fn<(name: string) => Promise<SeoReadinessResponse>>(async () => answer);
  fakeApi().on("GET", "/api/listings/{name}/ai-seo/readiness", ({ params }) =>
    readiness(params.name ?? ""),
  );
  return readiness;
}

/** The run behind AI Mode delivers `body` and ends. */
export async function runDelivers(runs: FakeAiRuns, body: ListingProposal) {
  await waitFor(() => expect(runs.streams).toHaveLength(1));
  runs.emit(proposalEvent(body), phaseEvent("done"));
}
