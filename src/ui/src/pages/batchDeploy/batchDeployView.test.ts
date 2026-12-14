import { describe, expect, it } from "vitest";
import type { RunResult } from "../../types";
import {
  batchFooterMessage,
  resultHeadline,
  resultNeedsAttention,
  resultTone,
  type FooterFacts,
} from "./batchDeployView";

function result(overrides: Partial<RunResult> = {}): RunResult {
  return { succeeded: 0, failed: 0, stale: 0, blocked: 0, partial: false, ...overrides };
}

describe("the batch result callout", () => {
  it.each<[string, Partial<RunResult>, ReturnType<typeof resultTone>, string, boolean]>([
    [
      "partial",
      { partial: true, succeeded: 1, failed: 1 },
      "info",
      "Batch partially applied.",
      true,
    ],
    ["stale and failed", { stale: 1, failed: 1 }, "danger", "Some listings became stale.", true],
    ["failed", { failed: 1 }, "danger", "Batch apply failed.", true],
    ["clean", { succeeded: 1 }, "ok", "All planned work finished.", false],
  ])("reads a %s result", (_label, counts, tone, headline, attention) => {
    const shown = result(counts);
    expect([resultTone(shown), resultHeadline(shown), resultNeedsAttention(shown)]).toEqual([
      tone,
      headline,
      attention,
    ]);
  });
});

const REVIEW: FooterFacts = {
  stage: "review",
  result: result(),
  canApply: false,
  previewsReady: true,
  readyPreviews: 0,
  requiredPreviews: 0,
  nothingToDo: false,
};

describe("the footer's sentence", () => {
  it.each<[string, Partial<FooterFacts>, string]>([
    [
      "an apply in flight",
      { stage: "applying" },
      "Apply runs exactly this plan, one listing at a time.",
    ],
    [
      "an apply that needs attention",
      { stage: "applied", result: result({ failed: 1 }) },
      "Review the affected listings, then plan again for the remaining work.",
    ],
    ["a clean apply", { stage: "applied" }, "All planned work finished."],
    [
      "a review ready to apply",
      { canApply: true },
      "Apply runs exactly this plan, one listing at a time.",
    ],
    [
      "a review still rendering previews",
      { canApply: true, previewsReady: false, readyPreviews: 1, requiredPreviews: 3 },
      "Preview images before applying (1 of 3)…",
    ],
    ["a review with nothing to do", { nothingToDo: true }, "No remote changes were found."],
    [
      "a blocked review with its previews ready",
      { result: result({ blocked: 1 }) },
      "Resolve the blocked listings, then plan again.",
    ],
    ["a review that cannot apply yet", {}, "Apply unlocks once the reviewed previews are ready."],
  ])("for %s", (_label, facts, sentence) => {
    expect(batchFooterMessage({ ...REVIEW, ...facts })).toBe(sentence);
  });
});
