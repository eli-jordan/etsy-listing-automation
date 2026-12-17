import type { components } from "../api/schema";

export type ClientEvent = components["schemas"]["ClientEvent"];

const REPORT_PATH = "/api/telemetry";
const FLUSH_MS = 5000;
const QUEUE_LIMIT = 1000;
/** A browser refuses beacons over 64 KB in flight. */
const EVENTS_PER_BEACON = 100;

let queue: ClientEvent[] | null = [];
let timer: ReturnType<typeof setTimeout> | undefined;

export function report(event: ClientEvent): void {
  if (queue === null || queue.length >= QUEUE_LIMIT) return;
  queue.push(event);
  timer ??= setTimeout(flush, FLUSH_MS);
}

function send(events: ClientEvent[]): boolean {
  const body = JSON.stringify({ events });
  return navigator.sendBeacon(REPORT_PATH, new Blob([body], { type: "application/json" }));
}

/** Sends what is queued; events the browser won't take yet wait for the next flush. */
export function flush(): void {
  clearTimeout(timer);
  timer = undefined;
  while (queue && queue.length > 0) {
    if (!send(queue.slice(0, EVENTS_PER_BEACON))) {
      timer = setTimeout(flush, FLUSH_MS);
      return;
    }
    queue = queue.slice(EVENTS_PER_BEACON);
  }
}

/** The server records no timings: drops what is queued and everything after it. */
export function stopReporting(): void {
  clearTimeout(timer);
  queue = null;
}
