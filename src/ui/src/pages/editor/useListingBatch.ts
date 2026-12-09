import { useCallback } from "react";
import type { ListingBatch } from "../../api/batches";
import { client, dataOf } from "../../api/client";
import { showAnswer, useData } from "../../shell/query";

export function useListingBatch(listing: string) {
  const queryKey = ["listing-batch", listing];
  const { data = null } = useData({
    queryKey,
    queryFn: () =>
      dataOf(
        client.GET("/api/listings/{name}/batch", { params: { path: { name: listing } } }),
      ).catch(() => null),
    enabled: listing !== "",
  });
  const setMember = useCallback(
    (member: ListingBatch) => showAnswer(["listing-batch", listing], member),
    [listing],
  );
  return [data, setMember] as const;
}
