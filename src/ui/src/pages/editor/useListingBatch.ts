import { useCallback } from "react";
import { getListingBatch, type ListingBatch } from "../../api/batches";
import { showAnswer, useData } from "../../shell/query";

export function useListingBatch(listing: string) {
  const queryKey = ["listing-batch", listing];
  const { data = null } = useData({
    queryKey,
    queryFn: () => getListingBatch(listing).catch(() => null),
    enabled: listing !== "",
  });
  const setMember = useCallback(
    (member: ListingBatch) => showAnswer(["listing-batch", listing], member),
    [listing],
  );
  return [data, setMember] as const;
}
