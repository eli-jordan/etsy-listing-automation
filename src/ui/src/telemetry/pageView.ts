import { report } from "./report";
import { inBackground, pendingCalls } from "./session";

const CHECK_MS = 250;
const QUIET_MS = 500;
const GIVE_UP_MS = 30_000;

export interface Page {
  /** The route's pattern, `/listings/:name`. */
  pattern: string;
  /** The listing, template or component it shows, when the route names one. */
  subject: string | undefined;
}

function inView(image: HTMLImageElement): boolean {
  const box = image.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight && box.width > 0;
}

function stillLoading(): boolean {
  return pendingCalls() > 0 || Array.from(document.images).some((i) => !i.complete && inView(i));
}

/** Whether anyone waits for it: not a picture off the screen, nor one fetched for later. */
function awaited({ name, initiatorType }: PerformanceResourceTiming): boolean {
  if (initiatorType !== "img") return !inBackground(name);
  return Array.from(document.images).some((i) => i.currentSrc === name && inView(i));
}

/**
 * One page opened, from the navigation until it is ready: no call or visible picture is still
 * loading, and none has finished for half a second. Ready is when the last of them finished, not
 * when the half second was up.
 */
export class PageView {
  private resources = 0;
  private cached = 0;
  private bytes = 0;
  private longTasksMs = 0;
  private lastEnd: number;
  private hidden = document.hidden;
  private ended = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly id: string,
    readonly page: Page,
    readonly start: number,
    private readonly paints: () => Record<string, number>,
  ) {
    this.lastEnd = start;
    requestAnimationFrame(() => this.finishedAt(performance.now()));
    this.timer = setTimeout(this.check, CHECK_MS);
  }

  private finishedAt(time: number) {
    if (!this.ended) this.lastEnd = Math.max(this.lastEnd, time);
  }

  loaded(entry: PerformanceResourceTiming, fromCache: boolean) {
    if (awaited(entry)) this.finishedAt(entry.responseEnd);
    this.resources += 1;
    this.bytes += entry.transferSize;
    if (fromCache) this.cached += 1;
  }

  blocked(ms: number) {
    this.longTasksMs += ms;
  }

  wasHidden() {
    this.hidden = true;
  }

  private readonly check = () => {
    const now = performance.now();
    if (stillLoading()) this.finishedAt(now);
    if (now - this.lastEnd >= QUIET_MS) this.end(true);
    else if (now - this.start >= GIVE_UP_MS) this.end(false);
    else this.timer = setTimeout(this.check, CHECK_MS);
  };

  /** `settled` is false for a page left, or given up on, before it was ready. */
  end(settled: boolean) {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    report({
      kind: "view",
      name: this.page.pattern,
      view: this.id,
      started_at: performance.timeOrigin + this.start,
      duration_ms: (settled ? this.lastEnd : performance.now()) - this.start,
      attributes: {
        settled,
        hidden: this.hidden,
        initial: this.start === 0,
        subject: this.page.subject ?? null,
        resources: this.resources,
        cached: this.cached,
        bytes: this.bytes,
        long_tasks_ms: Math.round(this.longTasksMs),
        ...(this.start === 0 ? this.paints() : {}),
      },
    });
  }
}
