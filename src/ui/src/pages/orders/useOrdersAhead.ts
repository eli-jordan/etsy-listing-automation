import { useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { orderListingQuery, orderPageQuery } from "../../api/queries";
import { useHeldPictures } from "../../hooks/useHeldPictures";
import { queryClient, useData } from "../../shell/query";
import { picturesLoading } from "../../telemetry/quiet";
import { pendingReads } from "../../telemetry/session";
import { mainPictures, picturedListings } from "./mainPictures";
import { AHEAD_FRESH_MS } from "./useOrderPage";

const CHECK_MS = 100;
const AHEAD = { ahead: true };

/** Whether an order on screen has everything it shows, its pictures included. */
function useAllLoaded(receipt: number): boolean {
  const { data: shown = false } = useData({
    ...orderPageQuery(receipt),
    enabled: false,
    select: () => true,
  });
  const [loaded, setLoaded] = useState<number | null>(null);
  useEffect(() => {
    if (!shown) return;
    const timer = setInterval(() => {
      if (pendingReads() > 0 || picturesLoading()) return;
      clearInterval(timer);
      setLoaded(receipt);
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [receipt, shown]);
  return loaded === receipt;
}

/** Reads the orders either side of the one on screen and holds their main pictures, `ahead` in
 * the order the seller is likely to want them, once `receipt` itself has loaded, which is what
 * it answers. */
export function useOrdersAhead(receipt: number, ahead: number[]): boolean {
  const loaded = useAllLoaded(receipt);
  const read = { enabled: loaded, staleTime: AHEAD_FRESH_MS };
  const pages = useQueries(
    { queries: ahead.map((each) => ({ ...orderPageQuery(each, AHEAD), ...read })) },
    queryClient,
  ).flatMap(({ data }) => data ?? []);
  const names = [...new Set(pages.flatMap(picturedListings))];
  const listings = useQueries(
    { queries: names.map((name) => ({ ...orderListingQuery(name, AHEAD), ...read })) },
    queryClient,
  );
  const pending = names.filter((_, at) => listings[at]?.isPending);
  const byName = new Map(names.map((name, at) => [name, listings[at]?.data]));
  const complete = pages.filter((p) => !picturedListings(p).some((n) => pending.includes(n)));
  useHeldPictures(loaded ? complete.flatMap((page) => mainPictures(page, byName)) : []);
  return loaded;
}
