import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import type { MapReadiness, PreparationJob } from "../api/preparation";
import { delivered, fakeApi, refusal } from "../test/api";
import { READY } from "../test/marigold";
import type { TemplateSummary } from "../types";
import { useTemplateReadiness } from "./useTemplateReadiness";

const READINESS = "/api/preparation/readiness";

const row = (
  name: string,
  renderer: TemplateSummary["renderer"] = "marigold",
): TemplateSummary => ({
  name,
  renderer,
  kind: "single",
  colours: [],
  photos: [],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
});
const job = (template: string, phase: PreparationJob["phase"]) =>
  ({ template, id: "job", phase }) as PreparationJob;
const NO_JOBS: PreparationJob[] = [];

/** Answers the readiness route with each of `answers` in turn, the last one from then on. */
function serveReadiness(...answers: (Record<string, MapReadiness> | Response)[]) {
  let served = 0;
  const api = fakeApi().on("GET", READINESS, () => answers[Math.min(served++, answers.length - 1)]);
  return { reads: () => api.sent("GET", READINESS), api };
}

it("reads every row's readiness in one request", async () => {
  const { reads, api } = serveReadiness({ first: READY.maps, next: READY.maps });
  const { result } = renderHook(() =>
    useTemplateReadiness([row("selected"), row("first"), row("next")], "selected", NO_JOBS),
  );
  await waitFor(() => expect(result.current.next?.can_render).toBe(true));
  expect(reads()).toHaveLength(1);
  expect(api.taken.filter((t) => t.path.endsWith("/preparation"))).toEqual([]);
});

it("reads nothing for a catalog without Marigold templates", async () => {
  const { reads } = serveReadiness({});
  renderHook(() => useTemplateReadiness([row("flat", "photo-warp")], null, NO_JOBS));
  await delivered();
  expect(reads()).toEqual([]);
});

it("does not read again when another row is selected", async () => {
  const { reads } = serveReadiness({});
  const jobs = [job("first", "running")];
  const { rerender } = renderHook(
    ({ selected }) => useTemplateReadiness([row("first"), row("other")], selected, jobs),
    { initialProps: { selected: "other" } },
  );
  await waitFor(() => expect(reads()).toHaveLength(1));
  rerender({ selected: "first" });
  rerender({ selected: "other" });
  await delivered();
  expect(reads()).toHaveLength(1);
});

it("ignores a stale read's late answer once the catalog changes", async () => {
  let finish!: (value: Record<string, MapReadiness>) => void;
  let served = 0;
  const api = fakeApi().on("GET", READINESS, () =>
    served++ === 0 ? new Promise((resolve) => (finish = resolve)) : {},
  );
  const { result, rerender } = renderHook(({ rows }) => useTemplateReadiness(rows, null, NO_JOBS), {
    initialProps: { rows: [row("first")] },
  });
  await waitFor(() => expect(api.sent("GET", READINESS)).toHaveLength(1));
  rerender({ rows: [row("first"), row("second")] });
  await act(async () => finish({ first: READY.maps }));
  await delivered();
  expect(result.current).toEqual({});
});

it("does not read again for the selected editor's own job", async () => {
  const { reads } = serveReadiness({});
  const { rerender } = renderHook(
    ({ jobs }) => useTemplateReadiness([row("selected"), row("other")], "selected", jobs),
    { initialProps: { jobs: NO_JOBS } },
  );
  await waitFor(() => expect(reads()).toHaveLength(1));
  rerender({ jobs: [job("selected", "running")] });
  await delivered();
  expect(reads()).toHaveLength(1);
});

it("reads again when a background row's job changes, keeping rows after a failed read", async () => {
  const { reads } = serveReadiness({ working: READY.maps }, refusal(500, "temporary failure"), {
    working: { ...READY.maps, can_render: false },
  });
  const { result, rerender } = renderHook(
    ({ jobs }) => useTemplateReadiness([row("selected"), row("working")], "selected", jobs),
    { initialProps: { jobs: NO_JOBS } },
  );
  await waitFor(() => expect(result.current.working?.can_render).toBe(true));
  rerender({ jobs: [job("working", "running")] });
  await waitFor(() => expect(reads()).toHaveLength(2));
  await delivered();
  expect(result.current.working?.can_render).toBe(true);
  rerender({ jobs: NO_JOBS });
  await waitFor(() => expect(result.current.working?.can_render).toBe(false));
  expect(reads()).toHaveLength(3);
});
