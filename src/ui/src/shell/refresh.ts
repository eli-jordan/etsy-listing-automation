import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

/**
 * One signal for "load what this page shows again". It fires when the app
 * comes back to the front, and when the seller pulls a phone page down
 * (`PullToRefresh`).
 *
 * Coming back is the window regaining focus (a desktop tab or window) or the
 * page becoming visible again: an iPhone Home Screen web app resumes from the
 * app switcher with only the latter. Both arrive on one return, so a focus
 * just after the page became visible is the same return.
 */

type Load = () => unknown;

interface Listener {
  load: Load;
  /** The page's own data, as opposed to the shell's (the nav badge). A pull
   * is offered only on a page that has some. */
  page: boolean;
}

const SAME_RETURN_MS = 1000;

const listeners = new Set<Listener>();
const watchers = new Set<() => void>();
let pageListeners = 0;
let becameVisibleAt = -Infinity;
let watchingReturns = false;

function run(load: Load): Promise<unknown> {
  try {
    return Promise.resolve(load());
  } catch (failure) {
    return Promise.reject(failure);
  }
}

function loadAll(): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled([...listeners].map((listener) => run(listener.load)));
}

function onVisibilityChange() {
  if (document.visibilityState !== "visible") return;
  becameVisibleAt = performance.now();
  void loadAll();
}

function onFocus() {
  if (performance.now() - becameVisibleAt < SAME_RETURN_MS) return;
  void loadAll();
}

function watchReturns() {
  if (watchingReturns) return;
  watchingReturns = true;
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", onFocus);
}

function changed() {
  for (const watcher of watchers) watcher();
}

/** Calls `load` whenever the app comes back to the front or the seller pulls
 * the page down, until the returned function is called. For a load set up
 * inside an effect; components use `useRefresh`. */
export function onRefresh(load: Load, { page = true } = {}): () => void {
  watchReturns();
  const listener = { load, page };
  listeners.add(listener);
  if (page) {
    pageListeners += 1;
    changed();
  }
  return () => {
    if (!listeners.delete(listener) || !page) return;
    pageListeners -= 1;
    changed();
  };
}

/** `onRefresh` for a component: the latest `load` runs each time. Pass
 * `page: false` for data the shell shows on every page. */
export function useRefresh(load: Load, { page = true } = {}): void {
  const latest = useEffectEvent(() => load());
  useEffect(() => onRefresh(() => latest(), { page }), [page]);
}

/** Loads everything again now, settling once every load has. */
export async function refreshNow(): Promise<void> {
  await loadAll();
}

function subscribe(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** Whether the page on screen has data to load again. */
export function useRefreshable(): boolean {
  return useSyncExternalStore(subscribe, () => pageListeners > 0);
}
