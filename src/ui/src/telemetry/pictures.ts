const KEPT = 300;

const loadedAt = new Map<string, number>();
const waiting = new Map<string, (endedAt: number) => void>();

function onEnd({ target, type }: Event) {
  if (!(target instanceof HTMLImageElement)) return;
  const now = performance.now();
  const src = target.currentSrc;
  const run = waiting.get(src);
  waiting.delete(src);
  if (type === "error") return;
  loadedAt.delete(src);
  loadedAt.set(src, now);
  const [oldest] = loadedAt.keys();
  if (loadedAt.size > KEPT && oldest !== undefined) loadedAt.delete(oldest);
  run?.(now);
}

export function watchPictures(): void {
  document.addEventListener("load", onEnd, { capture: true });
  document.addEventListener("error", onEnd, { capture: true });
}

/**
 * WebKit takes a `loading="lazy"` picture for one already in its memory, so its entry is written
 * as the load starts, with no end, size or Server-Timing, and no other entry follows.
 */
export function endsUnknown(entry: PerformanceResourceTiming): boolean {
  return (
    entry.initiatorType === "img" &&
    entry.requestStart > 0 &&
    entry.responseStart === 0 &&
    entry.transferSize === 0 &&
    entry.decodedBodySize === 0
  );
}

/** Runs with the time the picture an entry is for finished loading, now or when it does. A picture
 * that went before then never says so: the next entry for its address takes its place. */
export function whenLoaded(entry: PerformanceResourceTiming, run: (endedAt: number) => void): void {
  const known = loadedAt.get(entry.name);
  if (known !== undefined && known >= entry.startTime) run(known);
  else waiting.set(entry.name, run);
}
