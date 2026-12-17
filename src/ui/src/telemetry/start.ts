import type { createBrowserRouter } from "react-router-dom";
import { PageView, type Page } from "./pageView";
import { flush, report } from "./report";
import { currentViewId, nextViewId } from "./session";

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

function pageOf({ matches }: Router["state"]): Page {
  const last = matches.at(-1);
  const pattern = matches.reduce((path, { route }) => {
    if (!route.path) return path;
    return route.path.startsWith("/") ? route.path : `${path}/${route.path}`;
  }, "");
  return { pattern: pattern || "(no route)", subject: last?.params.name };
}

function open(id: string, page: Page, start: number) {
  views.at(-1)?.end(false);
  views.push(new PageView(id, page, start, () => paints));
  if (views.length > VIEWS_KEPT) views.shift();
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

function reportResource(entry: PerformanceResourceTiming, view: PageView) {
  // Chrome can stamp the network phases by a clock tens of milliseconds behind the page's, so a
  // request may seem to start before it was asked for.
  const asked =
    entry.requestStart > 0 ? Math.min(entry.startTime, entry.requestStart) : entry.startTime;
  const server = serverTiming(entry, "app")?.duration;
  report({
    kind: "resource",
    name: shortName(entry),
    view: view.id,
    started_at: performance.timeOrigin + entry.startTime,
    duration_ms: round(Math.max(0, entry.responseEnd - asked)),
    trace: serverTiming(entry, "trace")?.description ?? null,
    attributes: {
      initiator: entry.initiatorType,
      bytes: entry.transferSize,
      server_ms: server ?? null,
      // Another origin's phases read 0 unless it allows them to be timed.
      ...(entry.requestStart > 0 && {
        queued_ms: round(entry.requestStart - asked),
        wait_ms: round(entry.responseStart - entry.requestStart),
        download_ms: round(entry.responseEnd - entry.responseStart),
      }),
    },
  });
}

function onResource(entry: PerformanceResourceTiming) {
  if (entry.initiatorType === "beacon" || shortName(entry) === REPORT_PATH) return;
  const view = viewAt(entry.startTime);
  if (!view) return;
  // A cached answer carries the Server-Timing of the request that first fetched it.
  const fromCache = entry.transferSize === 0 && entry.decodedBodySize > 0;
  view.loaded(entry, fromCache);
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

/** Times every page this tab opens, what each loads and every slow press. Call it before the
 * first render, so a page's own loads come after the page view they belong to. */
export function startTelemetry(router: Router): void {
  if (typeof PerformanceObserver === "undefined") return;
  let path = router.state.location.pathname;
  open(currentViewId(), pageOf(router.state), 0);
  router.subscribe((state) => {
    if (state.location.pathname === path) return;
    path = state.location.pathname;
    open(nextViewId(), pageOf(state), performance.now());
  });
  observeBrowser();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    for (const drain of drains) drain();
    views.at(-1)?.wasHidden();
    flush();
  });
  window.addEventListener("pagehide", () => {
    for (const drain of drains) drain();
    views.at(-1)?.end(false);
    flush();
  });
}
