import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "../api/preparation";
import { READY } from "../test/marigold";
import { usePreparation } from "./usePreparation";
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const RUNNING_JOB: api.PreparationJob = {
  id: "job",
  template: "tee",
  kind: "prepare",
  phase: "running",
  step: "normals",
  elapsed: 3,
  placements_completed: 0,
  config_revision: "sha256:revision",
  placements_total: 1,
  error: null,
  last_event_sequence: 3,
  queue_position: null,
  waiting_for_backup: false,
  engine_version: "engine",
};

describe("usePreparation", () => {
  it("reattaches to existing work and reconnects without submitting a job", async () => {
    const job = RUNNING_JOB;
    const get = vi.spyOn(api, "getPreparation").mockResolvedValue({ ...READY, active_job: job });
    const submit = vi.spyOn(api, "prepareTemplate");
    let options: Parameters<typeof api.followPreparation>[1] | undefined;
    const close = vi.fn();
    const follow = vi.spyOn(api, "followPreparation").mockImplementation((_id, value) => {
      options = value;
      return { close };
    });
    const { result, unmount, rerender } = renderHook(
      ({ pending }) => usePreparation("tee", 0, pending),
      { initialProps: { pending: false } },
    );
    await waitFor(() => expect(result.current.preparation?.active_job?.id).toBe("job"));
    expect(submit).not.toHaveBeenCalled();
    vi.useFakeTimers();
    act(() => {
      for (let sequence = 4; sequence <= 8; sequence++)
        options?.onEvent({ ...job, job_id: job.id, sequence });
    });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(follow).toHaveBeenLastCalledWith("job", expect.objectContaining({ lastEventId: 8 }));
    act(() => options?.onError?.(new Error("drop")));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(get).toHaveBeenCalledTimes(3);
    expect(submit).not.toHaveBeenCalled();
    rerender({ pending: true });
    expect(close).toHaveBeenCalled();
    act(() => options?.onEvent({ ...job, job_id: job.id, sequence: 9 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(get).toHaveBeenCalledTimes(3);
    rerender({ pending: false });
    await act(async () => {});
    expect(get).toHaveBeenCalledTimes(4);
    expect(submit).not.toHaveBeenCalled();
    unmount();
    expect(close).toHaveBeenCalled();
  });
  it("reconnects after a resync from the start, naming no event", async () => {
    const job = RUNNING_JOB;
    vi.spyOn(api, "getPreparation").mockResolvedValue({ ...READY, active_job: job });
    let options: Parameters<typeof api.followPreparation>[1] | undefined;
    const follow = vi.spyOn(api, "followPreparation").mockImplementation((_id, value) => {
      options = value;
      return { close: vi.fn() };
    });
    const { result } = renderHook(() => usePreparation("tee", 0));
    await waitFor(() => expect(result.current.preparation?.active_job?.id).toBe("job"));
    vi.useFakeTimers();
    act(() => options?.onEvent({ ...job, job_id: job.id, sequence: 4 }));
    act(() => options?.onEvent({ resync: true }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(follow.mock.lastCall?.[1]).not.toHaveProperty("lastEventId");
  });

  it("discards a late status response after switching template", async () => {
    let finish!: (v: api.Preparation) => void;
    vi.spyOn(api, "getPreparation").mockImplementation((name) =>
      name === "old"
        ? new Promise((r) => {
            finish = r;
          })
        : Promise.resolve({ ...READY, template: name }),
    );
    const { result, rerender } = renderHook(({ name }) => usePreparation(name, 0), {
      initialProps: { name: "old" },
    });
    rerender({ name: "new" });
    await waitFor(() => expect(result.current.preparation?.template).toBe("new"));
    await act(async () => finish({ ...READY, template: "old" }));
    expect(result.current.preparation?.template).toBe("new");
  });
});

it("retains idle readiness without decoding it repeatedly and refreshes on focus", async () => {
  vi.useFakeTimers();
  const get = vi.spyOn(api, "getPreparation").mockResolvedValue(READY);
  const { result } = renderHook(() => usePreparation("tee", 0));
  await act(async () => {});
  expect(result.current.preparation).toEqual(READY);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(12000);
  });
  expect(get).toHaveBeenCalledTimes(1);
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(get).toHaveBeenCalledTimes(2);
});

it("defers automatic readiness reads while a composite is pending and resumes fresh", async () => {
  vi.useFakeTimers();
  const get = vi.spyOn(api, "getPreparation").mockResolvedValue(READY);
  const { result, rerender } = renderHook(({ pending }) => usePreparation("tee", 0, pending), {
    initialProps: { pending: false },
  });
  await act(async () => {});
  expect(result.current.preparation).toEqual(READY);
  rerender({ pending: true });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    result.current.reload();
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(get).toHaveBeenCalledTimes(1);
  expect(result.current.preparation).toEqual(READY);
  get.mockResolvedValue({ ...READY, config_revision: "sha256:new-revision" });
  rerender({ pending: false });
  await act(async () => {});
  expect(get).toHaveBeenCalledTimes(2);
  expect(result.current.preparation?.config_revision).toBe("sha256:new-revision");
});

it("reports a failed read and tries again after a pause", async () => {
  vi.useFakeTimers();
  const get = vi
    .spyOn(api, "getPreparation")
    .mockRejectedValueOnce(new Error("Could not read preparation."))
    .mockRejectedValueOnce("offline")
    .mockResolvedValue(READY);
  const { result } = renderHook(() => usePreparation("tee", 0));
  await act(async () => {});
  expect(result.current.error).toBe("Could not read preparation.");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(result.current.error).toBe("Could not read map status");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(get).toHaveBeenCalledTimes(3);
  expect(result.current.preparation).toEqual(READY);
  expect(result.current.error).toBe("");
});

it("drops a read that fails after the template is closed", async () => {
  vi.useFakeTimers();
  let fail!: (reason: Error) => void;
  const get = vi
    .spyOn(api, "getPreparation")
    .mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
  const { result, unmount } = renderHook(() => usePreparation("tee", 0));
  unmount();
  await act(async () => fail(new Error("late")));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(result.current.error).toBe("");
  expect(get).toHaveBeenCalledTimes(1);
});
