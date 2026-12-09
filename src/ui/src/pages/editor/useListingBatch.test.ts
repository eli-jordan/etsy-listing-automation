import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi, beforeEach } from "vitest";
import * as batchesApi from "../../api/batches";
import { useListingBatch } from "./useListingBatch";
import { type FakeBatches, fakeBatches } from "../../test/batches";
import { refusal } from "../../test/api";

let batches: FakeBatches;
beforeEach(() => {
  batches = fakeBatches();
});

afterEach(() => vi.restoreAllMocks());

const MEMBER = { batch_id: "b1", reviewed: false } as unknown as batchesApi.ListingBatch;

it("asks again under the new name after a rename, which carries the batch row", async () => {
  const get = batches.getListingBatch.mockResolvedValue(MEMBER);
  const { rerender } = renderHook(({ name }) => useListingBatch(name), {
    initialProps: { name: "take-a-hike" },
  });
  await waitFor(() => expect(get).toHaveBeenCalledWith("take-a-hike"));

  rerender({ name: "trail-ready" });

  await waitFor(() => expect(get).toHaveBeenCalledWith("trail-ready"));
});

it("offers no batch when the batch cannot be loaded", async () => {
  batches.getListingBatch.mockResolvedValue(refusal(500, "boom"));
  const { result } = renderHook(() => useListingBatch("take-a-hike"));

  await waitFor(() => expect(batches.getListingBatch).toHaveBeenCalled());
  expect(result.current[0]).toBeNull();
});
