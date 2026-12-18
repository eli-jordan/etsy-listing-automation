import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as api from "../api/preparation";
import { READY } from "../test/marigold";
import type { TemplateSummary } from "../types";
import { useTemplateReadiness } from "./useTemplateReadiness";

afterEach(() => vi.restoreAllMocks());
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
const job = (template: string, phase: api.PreparationJob["phase"]) =>
  ({ template, id: "job", phase }) as api.PreparationJob;

it("reads every row's readiness in one request", async () => {
  const read = vi
    .spyOn(api, "getMapReadiness")
    .mockResolvedValue({ first: READY.maps, next: READY.maps });
  const get = vi.spyOn(api, "getPreparation");
  const { result } = renderHook(() =>
    useTemplateReadiness([row("selected"), row("first"), row("next")], "selected", []),
  );
  await waitFor(() => expect(result.current.next?.can_render).toBe(true));
  expect(read).toHaveBeenCalledTimes(1);
  expect(get).not.toHaveBeenCalled();
});

it("reads nothing for a catalog without Marigold templates", async () => {
  const read = vi.spyOn(api, "getMapReadiness").mockResolvedValue({});
  renderHook(() => useTemplateReadiness([row("flat", "photo-warp")], null, []));
  await act(async () => {});
  expect(read).not.toHaveBeenCalled();
});

it("aborts a stale read on template selection and ignores its late result", async () => {
  let finish!: (value: Record<string, api.MapReadiness>) => void;
  const read = vi
    .spyOn(api, "getMapReadiness")
    .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    .mockResolvedValue({});
  const { result, rerender } = renderHook(
    ({ selected }) => useTemplateReadiness([row("first")], selected, []),
    { initialProps: { selected: "other" } },
  );
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  const signal = read.mock.calls[0]?.[0];
  rerender({ selected: "first" });
  expect(signal?.aborted).toBe(true);
  await act(async () => finish({ first: READY.maps }));
  expect(result.current).toEqual({});
});

it("does not read again for the selected editor's own job", async () => {
  const read = vi.spyOn(api, "getMapReadiness").mockResolvedValue({});
  const { rerender } = renderHook(
    ({ jobs }: { jobs: api.PreparationJob[] }) =>
      useTemplateReadiness([row("selected"), row("other")], "selected", jobs),
    { initialProps: { jobs: [] as api.PreparationJob[] } },
  );
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  await act(async () => rerender({ jobs: [job("selected", "running")] }));
  expect(read).toHaveBeenCalledTimes(1);
});

it("reads again when a background row's job changes, keeping rows after a failed read", async () => {
  const read = vi
    .spyOn(api, "getMapReadiness")
    .mockResolvedValueOnce({ working: READY.maps })
    .mockRejectedValueOnce(new Error("temporary failure"))
    .mockResolvedValue({ working: { ...READY.maps, can_render: false } });
  const { result, rerender } = renderHook(
    ({ jobs }: { jobs: api.PreparationJob[] }) =>
      useTemplateReadiness([row("selected"), row("working")], "selected", jobs),
    { initialProps: { jobs: [] as api.PreparationJob[] } },
  );
  await waitFor(() => expect(result.current.working?.can_render).toBe(true));
  await act(async () => rerender({ jobs: [job("working", "running")] }));
  expect(result.current.working?.can_render).toBe(true);
  await act(async () => rerender({ jobs: [] }));
  await waitFor(() => expect(result.current.working?.can_render).toBe(false));
  expect(read).toHaveBeenCalledTimes(3);
});
