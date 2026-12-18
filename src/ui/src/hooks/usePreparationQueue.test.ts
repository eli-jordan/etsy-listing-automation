import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeApi, refusal } from "../test/api";
import { fakeCalibrator } from "../test/calibrator";
import * as api from "../api/preparation";
import { preparationJob } from "../test/calibratorServer";
import { usePreparationQueue } from "./usePreparationQueue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("keeps the queued, running and cancelling jobs, reading again every 3 seconds", async () => {
  vi.useFakeTimers();
  const waiting = preparationJob({ id: "waiting", phase: "queued" });
  const list = fakeCalibrator()
    .listPreparationJobs.mockResolvedValueOnce([
      waiting,
      preparationJob({ id: "done", phase: "completed" }),
    ])
    .mockResolvedValueOnce(refusal(500, "offline"))
    .mockResolvedValue([preparationJob({ id: "stopping", phase: "cancelling" })]);
  const { result } = renderHook(() => usePreparationQueue());
  await act(async () => {});
  expect(result.current).toEqual([waiting]);

  // A failed read keeps what was shown; the editor's own status names the problem.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(result.current).toEqual([waiting]);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(list).toHaveBeenCalledTimes(3);
  expect(result.current.map((job) => job.id)).toEqual(["stopping"]);
  const sent = fakeApi().sent("GET", "/api/preparation/jobs");
  expect(sent.map((request) => request.query.get("active_only"))).toEqual(["true", "true", "true"]);
});

it("stops reading once unmounted, even with a read in flight", async () => {
  vi.useFakeTimers();
  let answer!: (jobs: api.PreparationJob[]) => void;
  const list = fakeCalibrator()
    .listPreparationJobs.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    .mockResolvedValue([]);
  const { result, unmount } = renderHook(() => usePreparationQueue());
  unmount();
  await act(async () => answer([preparationJob({ phase: "running" })]));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(9000);
  });
  expect(result.current).toEqual([]);
  expect(list).toHaveBeenCalledTimes(1);
});
