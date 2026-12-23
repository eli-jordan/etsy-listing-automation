import type { FetchQueryOptions, QueryKey } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { batchQuery } from "../api/batches";
import { getListing } from "../api/listings";
import { orderPageQuery } from "../api/queries";
import { DEFERRED_PAGES } from "./deferredPages";
import { queryClient } from "./query";

const AHEAD = { ahead: true };
const FRESH_MS = 5_000;
/** An editor starts from its document as it was read, so an old one must not wait for it. */
const KEEP_EDITOR_DOC_MS = 10_000;

/** Gives `take` the query of the page at `to`, if it has one. */
function withQuery<R>(
  to: string,
  take: <T, K extends QueryKey>(query: FetchQueryOptions<T, Error, T, K>) => R,
): R | undefined {
  const [, kind, id = "", below] = to.split("/");
  if (!id || id === "new" || below || to in DEFERRED_PAGES) return undefined;
  const name = decodeURIComponent(id);
  if (kind === "orders") return take(orderPageQuery(Number(name), AHEAD));
  if (kind === "batches") return take(batchQuery(name, AHEAD));
  if (kind === "listings")
    return take({
      queryKey: ["listing-editor", name],
      queryFn: () => getListing(name, AHEAD),
      gcTime: KEEP_EDITOR_DOC_MS,
    });
  return undefined;
}

function prefetch<T, K extends QueryKey>(query: FetchQueryOptions<T, Error, T, K>): void {
  // On screen already: an editor's document must not change under it.
  if (queryClient.getQueryCache().find({ queryKey: query.queryKey })?.isActive()) return;
  void queryClient.prefetchQuery({ ...query, staleTime: FRESH_MS });
}

/** Loads what the page at `to` shows, and its code if that is apart, so opening it waits for
 * nothing. A failure is left for the page itself to meet. */
export function prefetchPage(to: string): void {
  const code: Record<string, () => Promise<unknown>> = DEFERRED_PAGES;
  code[to]?.().catch(() => undefined);
  withQuery(to, prefetch);
}

/** Whether the page at `to` can show what it is for at once. */
export const pageLoaded = (to: string): boolean =>
  withQuery(to, ({ queryKey }) => queryClient.getQueryData(queryKey) !== undefined) ?? false;

/** `schedule` loads a page's data once the pointer, the focus or a highlight has rested on it for
 * `delay`; another one, or `cancel`, drops it before then. */
export function usePagePrefetch(delay: number) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = useCallback(() => clearTimeout(timer.current), []);
  useEffect(() => cancel, [cancel]);
  const schedule = useCallback(
    (to: string) => {
      cancel();
      timer.current = setTimeout(() => prefetchPage(to), delay);
    },
    [cancel, delay],
  );
  return { schedule, cancel };
}
