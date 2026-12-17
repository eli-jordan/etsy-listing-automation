import type { createBrowserRouter } from "react-router-dom";
import { PageView, type Page, type Resumed } from "./pageView";
import { endsUnknown, watchPictures, whenLoaded } from "./pictures";
import { inView, loadFinished } from "./quiet";
import { flush, report } from "./report";
import { currentViewId, inBackground, nextViewId } from "./session";

/** `interactionId` is missing from TypeScript's DOM types. */
type InteractionTiming = PerformanceEventTiming & { interactionId?: number };
type Router = Pick<ReturnType<typeof createBrowserRouter>, "state" | "subscribe">;

const REPORT_PATH = "/api/telemetry";
/** The least the browser reports: slower than this feels slow. */
const SLOW_INTERACTION_MS = 104;
const VIEWS_KEPT = 20;

const views: PageView[] = [];
const paints: Record<string, number> = {};
/** Handles the entries each observer has been given but not told about yet. */
const drains: (() => void)[] = [];
let hiddenAt = -Infinity;

function pageOf({ matches, location }: Router["state"]): Page {
  const last = matches.at(-1);
  const pattern = matches.reduce((path, { route }) => {
    if (!route.path) return path;
    return route.path.startsWith("/") ? route.path : `${path}/${route.path}`;
  }, "");
  return { pattern: pattern || "(no route)", subject: last?.params.name, path: location.pathname };
}

function open(id: string, page: Page, start: number, resumed?: Resumed) {
  views.at(-1)?.end();
  views.push(new PageView(id, page, start, () => paints, resumed));
  if (views.length > VIEWS_KEPT) views.shift();
}

/** The page on screen; none while nothing is timed. */
export const openView = (): PageView | undefined => views.at(-1);

export const wasHiddenSince = (time: number) => document.hidden || hiddenAt >= time;

/** The page at `path` shows what it is for. The page being left can still render after the next
 * one is opened, so a path that isn't the open page's is ignored. */
export function pageUsable(path: string): void {
  const view = views.at(-1);
  if (view?.page.path === path) view.becameUsable();
}

/** Entries arrive after the fact, so a late one still belongs to the page it started on. */
function viewAt(time: number): PageView | undefined {
  return views.filter((view) => view.start <= time).at(-1);
}

const round = (ms: number) => Math.round(ms * 10) / 10;

function serverTiming(entry: PerformanceResourceTiming, name: string) {
  // Optional in browsers that tell a page about it over HTTPS only.
  return (entry.serverTiming as readonly PerformanceServerTiming[] | undefined)?.find(
    (timing) => timing.name === name,
  );
}

/** Enough to tell what it was without the names in its address: `/api/files`, or the host. */
function shortName({ name, initiatorType }: PerformanceResourceTiming): string {
  if (initiatorType === "navigation") return "document";
  const { origin, host, pathname } = new URL(name, location.href);
  return origin === location.origin ? pathname.split("/").slice(0, 3).join("/") : host;
}

/** Whether anyone waits for it: not a picture off the screen, nor one fetched for later. */
function awaited({ name, initiatorType }: PerformanceResourceTiming): boolean {
  if (initiatorType !== "img") return !inBackground(name);
  return Array.from(document.images).some((i) => i.currentSrc === name && inView(i));
}

/** Where on this server it was asked for, by which the server finds the request. */
function addressHere({ name }: PerformanceResourceTiming): string | null {
  const { origin, pathname, search } = new URL(name, location.href);
  return origin === location.origin ? pathname + search : null;
}

function onUntimedPicture(entry: PerformanceResourceTiming, view: PageView) {
  whenLoaded(entry, (endedAt) => {
    if (awaited(entry)) loadFinished(entry.startTime, endedAt);
    view.loaded(0, false);
    report({
      kind: "resource",
      name: shortName(entry),
      view: view.id,
      started_at: performance.timeOrigin + entry.startTime,
      duration_ms: round(endedAt - entry.startTime),
      address: addressHere(entry),
      attributes: { initiator: entry.initiatorType },
    });
  });
}

/** WebKit gives a file it took from its cache, or checked is still current, no answer time, and
 * sometimes the Server-Timing of the request that first fetched it. The server knows which it was.
 * The app's own calls are left alone: nothing caches them. */
function mayBeCached({ initiatorType, requestStart, responseStart }: PerformanceResourceTiming) {
  return initiatorType !== "fetch" && requestStart > 0 && responseStart === 0;
}

function reportResource(entry: PerformanceResourceTiming, view: PageView) {
  // Chrome can stamp the network phases by a clock tens of milliseconds behind the page's, so a
  // request may seem to start before it was asked for.
  const asked =
    entry.requestStart > 0 ? Math.min(entry.startTime, entry.requestStart) : entry.startTime;
  const address = mayBeCached(entry) ? addressHere(entry) : null;
  report({
    kind: "resource",
    name: shortName(entry),
    view: view.id,
    started_at: performance.timeOrigin + entry.startTime,
    duration_ms: round(Math.max(0, entry.responseEnd - asked)),
    ...(address === null
      ? { trace: serverTiming(entry, "trace")?.description ?? null }
      : { address }),
    attributes: {
      initiator: entry.initiatorType,
      bytes: entry.transferSize,
      server_ms: address === null ? (serverTiming(entry, "app")?.duration ?? null) : null,
      // Another origin's phases read 0 unless it allows them to be timed.
      ...(entry.requestStart > 0 && { queued_ms: round(entry.requestStart - asked) }),
      ...(entry.requestStart > 0 &&
        entry.responseStart > 0 && {
          wait_ms: round(entry.responseStart - entry.requestStart),
          download_ms: round(entry.responseEnd - entry.responseStart),
        }),
    },
  });
}

/** Nothing was sent for it: the answer came from the cache, or from a request another element had
 * just made. It carries the Server-Timing of that earlier request. WebKit may not give its size. */
function reusedAnswer(entry: PerformanceResourceTiming): boolean {
  if (entry.transferSize > 0) return false;
  return entry.decodedBodySize > 0 || serverTiming(entry, "trace") !== undefined;
}

function onResource(entry: PerformanceResourceTiming) {
  if (entry.initiatorType === "beacon" || shortName(entry) === REPORT_PATH) return;
  const view = viewAt(entry.startTime);
  if (!view) return;
  if (endsUnknown(entry)) {
    onUntimedPicture(entry, view);
    return;
  }
  const fromCache = reusedAnswer(entry);
  // WebKit can end a shared answer's second entry long after its picture was shown.
  const endKnown = !fromCache || entry.decodedBodySize > 0;
  if (endKnown && awaited(entry)) loadFinished(entry.startTime, entry.responseEnd);
  view.loaded(entry.transferSize, fromCache);
  if (!fromCache) reportResource(entry, view);
}

function targetOf(node: Node | null): string | null {
  const element =
    node instanceof Element ? (node.closest("button, a, input, [role]") ?? node) : null;
  if (!element) return null;
  return [element.localName, ...Array.from(element.classList).slice(0, 2)].join(".");
}

/** One press is several events (pointerdown, pointerup, click): its slowest stands for it. */
function onInteractions(entries: InteractionTiming[]) {
  const slowest = new Map<number, InteractionTiming>();
  for (const entry of entries) {
    if (!entry.interactionId) continue;
    const known = slowest.get(entry.interactionId);
    if (!known || entry.duration > known.duration) slowest.set(entry.interactionId, entry);
  }
  for (const entry of slowest.values()) {
    const view = viewAt(entry.startTime);
    if (!view) continue;
    report({
      kind: "interaction",
      name: entry.name,
      view: view.id,
      started_at: performance.timeOrigin + entry.startTime,
      duration_ms: entry.duration,
      attributes: {
        page: view.page.pattern,
        target: targetOf(entry.target),
        delay_ms: round(entry.processingStart - entry.startTime),
        processing_ms: round(entry.processingEnd - entry.processingStart),
      },
    });
  }
}

function observe<E extends PerformanceEntry>(
  type: string,
  onEntries: (entries: E[]) => void,
  options: { durationThreshold?: number } = {},
) {
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
  const observer = new PerformanceObserver((list) => onEntries(list.getEntries() as E[]));
  observer.observe({ type, buffered: true, ...options });
  drains.push(() => onEntries(observer.takeRecords() as E[]));
}

function observeBrowser() {
  // Its document has arrived by now; an observer would be told of it twice.
  (performance.getEntriesByType("navigation") as PerformanceResourceTiming[]).forEach(onResource);
  observe<PerformanceResourceTiming>("resource", (entries) => entries.forEach(onResource));
  observe("longtask", (entries) => {
    for (const task of entries) viewAt(task.startTime)?.blocked(task.duration);
  });
  observe("paint", (entries) => {
    const first = entries.find((entry) => entry.name === "first-contentful-paint");
    if (first) paints.fcp_ms = Math.round(first.startTime);
  });
  observe("largest-contentful-paint", (entries) => {
    const largest = entries.at(-1);
    if (largest) paints.lcp_ms = Math.round(largest.startTime);
  });
  observe("event", onInteractions, { durationThreshold: SLOW_INTERACTION_MS });
}

/** A phone may end a hidden app without another word, so its page view ends here. */
function leave() {
  hiddenAt = performance.now();
  for (const drain of drains) drain();
  views.at(-1)?.wasHidden();
  views.at(-1)?.end();
  flush();
}

function resume() {
  const left = views.at(-1);
  if (left) open(nextViewId(), left.page, performance.now(), { shown: left.shown });
}

/** Times every page this tab opens, what each loads and every slow press. Call it before the
 * first render, so a page's own loads come after the page view they belong to. */
export function startTelemetry(router: Router): void {
  if (typeof PerformanceObserver === "undefined") return;
  open(currentViewId(), pageOf(router.state), 0);
  router.subscribe((state) => {
    if (state.location.pathname === views.at(-1)?.page.path) return;
    open(nextViewId(), pageOf(state), performance.now());
  });
  observeBrowser();
  watchPictures();
  // Capturing, so a return has its own view before the app asks for newer data (shell/query.ts).
  document.addEventListener("visibilitychange", () => (document.hidden ? leave() : resume()), {
    capture: true,
  });
  window.addEventListener("pagehide", () => {
    for (const drain of drains) drain();
    views.at(-1)?.end();
    flush();
  });
}
