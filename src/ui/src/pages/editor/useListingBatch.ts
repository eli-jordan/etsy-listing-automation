import { queryOptions } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ListingBatch } from "../../api/batches";
import { client, dataOf } from "../../api/client";
import { CATALOG_FRESH_MS } from "../../api/queries";
import { showAnswer, useData } from "../../shell/query";

/** The batch ``listing`` was made in, or ``null``. */
export function listingBatchQuery(listing: string) {
  return queryOptions({
    queryKey: ["listing-batch", listing],
    queryFn: () =>
      dataOf(
        client.GET("/api/listings/{name}/batch", { params: { path: { name: listing } } }),
      ).catch(() => null),
    staleTime: CATALOG_FRESH_MS,
    enabled: listing !== "",
  });
}

export function useListingBatch(listing: string) {
  const { data = null } = useData(listingBatchQuery(listing));
  const setMember = useCallback(
    (member: ListingBatch) => showAnswer(["listing-batch", listing], member),
    [listing],
  );
  return [data, setMember] as const;
}
