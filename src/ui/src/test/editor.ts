import { expect, vi } from "vitest";
import { waitFor } from "@testing-library/react";
import * as seoApi from "../api/seo";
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

export function mockSeoReadiness(answer: SeoReadinessResponse = seoReadiness()) {
  return vi.spyOn(seoApi, "getSeoReadiness").mockResolvedValue(answer);
}

/** The run behind AI Mode delivers `body` and ends. */
export async function runDelivers(runs: FakeAiRuns, body: ListingProposal) {
  await waitFor(() => expect(runs.streams).toHaveLength(1));
  runs.emit(proposalEvent(body), phaseEvent("done"));
}
