import {
  focusManager,
  hashKey,
  notifyManager,
  type Query,
  QueryClient,
  QueryObserver,
  type QueryKey,
  useQuery,
  type UseQueryOptions,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: {
      /** Load again on the refresh signal: when the app comes back to the front, and on a
       * phone's pull down. `"shell"` for data the shell shows on every page, which alone
       * doesn't make a page pullable. */
      refresh?: "page" | "shell";
    };
  }
}

/**
 * The app's one query cache. Hooks pass it explicitly (`useData`), so a component renders
 * without a provider, in the app and in a test alike.
 *
 * Every query fails at once (no retry), loads whatever the browser thinks of the network, and
 * keeps polling in the background, as the hand-written loads it replaced did. Only a query
 * that asks for the refresh signal (`meta.refresh`) loads again when the app comes back.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      networkMode: "always",
      refetchOnReconnect: false,
      refetchIntervalInBackground: true,
      refetchOnWindowFocus: (query) => observedFor(query, "page") || observedFor(query, "shell"),
    },
  },
});

// Answers reach React in the same turn they arrive, as a setState in `.then` did.
notifyManager.setScheduler(queueMicrotask);

type AnyQuery = Query<unknown, Error, unknown, QueryKey>;

function observedFor(query: AnyQuery, refresh: "page" | "shell"): boolean {
  return query.observers.some((observer) => observer.options.meta?.refresh === refresh);
}

/**
 * Coming back to the front is the window regaining focus (a desktop tab or window) or the page
 * becoming visible again: an iPhone Home Screen web app resumes from the app switcher with
 * only the latter. Both arrive on one return, so a focus just after the page became visible is
 * the same return.
 */
const SAME_RETURN_MS = 1000;
let becameVisibleAt = -Infinity;

focusManager.setEventListener((handleFocus) => {
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") becameVisibleAt = performance.now();
    handleFocus();
  };
  const onFocus = () => {
    if (performance.now() - becameVisibleAt >= SAME_RETURN_MS) handleFocus();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", onFocus);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("focus", onFocus);
  };
});
queryClient.mount();

/** For a query that loads again when the page becomes visible, but not on a window's focus. */
export function becameVisible(): boolean {
  return performance.now() - becameVisibleAt < SAME_RETURN_MS;
}

/** `useQuery` against the app's cache. */
export function useData<T, Shown = T, K extends QueryKey = QueryKey>(
  options: UseQueryOptions<T, Error, Shown, K>,
): UseQueryResult<Shown, Error> {
  return useQuery(options, queryClient);
}

/** Why a query has nothing to show: its load failed before any answered. A later failure
 * keeps the last answer on show and says nothing. */
export function loadFailure(read: { data: unknown; error: Error | null }): string {
  return read.error && read.data === undefined ? read.error.message : "";
}

/**
 * `placeholderData` that keeps the last answer on show while the query's key still starts
 * with `prefix`, so a change in what comes after it (a save, a tab) loads again with the data
 * still showing, and a change in the prefix (another item) shows nothing until it loads.
 */
export function keepWhile<T>(prefix: QueryKey) {
  const wanted = hashKey(prefix);
  return (previous: T | undefined, query?: Query<T, Error, T, QueryKey>): T | undefined =>
    query && hashKey(query.queryKey.slice(0, prefix.length)) === wanted ? previous : undefined;
}

/** Shows what the server answered an action with, dropping a load of the same query still on
 * its way, so it can't put the old answer back. */
export function showAnswer<T>(queryKey: QueryKey, answer: T | ((current: T | undefined) => T)) {
  void queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData<T>(queryKey, answer);
}

/** An editor's starting document: read once per visit and dropped when the editor goes, so a
 * later visit never starts from an older copy. The editor that just named a document seeds the
 * new address with `setQueryData` before navigating, so no read can answer older than the save it
 * flushed. */
export function useEditorDoc<T>(queryKey: QueryKey, queryFn: () => Promise<T>, enabled = true) {
  const read = useData({ queryKey, queryFn, enabled, staleTime: Infinity, refetchOnMount: false });
  const hash = hashKey(queryKey);
  useEffect(
    () => () => {
      const query = queryClient.getQueryCache().get(hash);
      if (query) queryClient.getQueryCache().remove(query);
    },
    [hash],
  );
  return read;
}

let refreshers = 0;

/** Calls `load` on the refresh signal until the returned function is called: for a load that
 * isn't a query of its own, such as an event stream's catch-up read. */
export function onRefresh(load: () => unknown, { page = true } = {}): () => void {
  const observer = new QueryObserver(queryClient, {
    queryKey: ["refresh", ++refreshers],
    queryFn: async () => {
      await load();
      return null;
    },
    // Held from the start, so subscribing loads nothing.
    initialData: null,
    refetchOnMount: false,
    gcTime: 0,
    meta: { refresh: page ? "page" : "shell" },
  });
  return observer.subscribe(() => {});
}

/** Loads every query on the refresh signal again now (a phone's pull down), settling once
 * every load has. */
export function refreshNow(): Promise<void> {
  return queryClient.refetchQueries({
    type: "active",
    predicate: (query) => observedFor(query, "page") || observedFor(query, "shell"),
  });
}

function subscribe(changed: () => void): () => void {
  return queryClient.getQueryCache().subscribe(changed);
}

function pageHasData(): boolean {
  return queryClient
    .getQueryCache()
    .findAll({ type: "active" })
    .some((q) => observedFor(q, "page"));
}

/** Whether the page on screen has data to load again. */
export function useRefreshable(): boolean {
  return useSyncExternalStore(subscribe, pageHasData);
}
