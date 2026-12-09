import { useCallback } from "react";
import { getListingBatch, type ListingBatch } from "../../api/batches";
import { useResource } from "../../hooks/useResource";

export function useListingBatch(listing: string) {
  const load = useCallback(() => getListingBatch(listing).catch(() => null), [listing]);
  const { data = null, setData } = useResource(listing === "" ? null : load);
  const setMember = useCallback((member: ListingBatch) => setData(() => member), [setData]);
  return [data, setMember] as const;
}
