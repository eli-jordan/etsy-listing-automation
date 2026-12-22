import { picturesLoading, QuietWatch } from "./quiet";
import { report } from "./report";
import { pendingCalls } from "./session";

export interface Page {
  /** The route's pattern, `/listings/:name`. */
  pattern: string;
  /** The listing, template or component it shows, when the route names one. */
  subject: string | undefined;
  /** Its address, never reported. */
  path: string;
}

/** How a view began, when it wasn't a navigation: the app came back to the front on the page. */
export interface Resumed {
  /** Its content was on screen before, so what it waits for is the newer copy. */
  shown: boolean;
}

const onceReady = new Set<() => void>();

/** Runs `load` once, when a page is ready: for what may be wanted later, so that no page waits for
 * it. Gives what takes it back. */
export function whenPageReady(load: () => void): () => void {
  onceReady.add(load);
  return () => onceReady.delete(load);
}

/**
 * One page opened, or returned to, until it is ready: its content is on screen, and no call or
 * visible picture has been loading for half a second.
 */
export class PageView {
  private resources = 0;
  private cached = 0;
  private bytes = 0;
  private longTasksMs = 0;
  private hidden = document.hidden;
  private ended = false;
  private usable: boolean;
  private readonly quiet: QuietWatch;

  constructor(
    readonly id: string,
    readonly page: Page,
    readonly start: number,
    private readonly paints: () => Record<string, number>,
    private readonly resumed: Resumed | null = null,
  ) {
    this.usable = resumed?.shown ?? false;
    this.quiet = new QuietWatch(start, {
      loading: () => pendingCalls() > 0 || picturesLoading(),
      held: () => !this.usable,
      onQuiet: (lastEnd) => this.finish(true, lastEnd),
      onGiveUp: () => this.end(),
    });
  }

  get shown(): boolean {
    return this.usable;
  }

  loaded(bytes: number, fromCache: boolean) {
    this.resources += 1;
    this.bytes += bytes;
    if (fromCache) this.cached += 1;
  }

  blocked(ms: number) {
    this.longTasksMs += ms;
  }

  /** What the page is for is on screen. Later calls change nothing. */
  becameUsable() {
    if (this.usable) return;
    this.usable = true;
    const now = performance.now();
    this.quiet.finishedAt(now);
    report({
      kind: "usable",
      name: this.page.pattern,
      view: this.id,
      started_at: performance.timeOrigin + this.start,
      duration_ms: now - this.start,
      attributes: { hidden: this.hidden },
    });
  }

  wasHidden() {
    this.hidden = true;
  }

  /** Left, or given up on, before it was ready. */
  end() {
    this.finish(false, performance.now());
  }

  private finish(settled: boolean, endedAt: number) {
    if (this.ended) return;
    this.ended = true;
    this.quiet.stop();
    report({
      kind: "view",
      name: this.page.pattern,
      view: this.id,
      started_at: performance.timeOrigin + this.start,
      duration_ms: endedAt - this.start,
      attributes: {
        settled,
        hidden: this.hidden,
        initial: this.start === 0,
        resumed: this.resumed !== null,
        subject: this.page.subject ?? null,
        resources: this.resources,
        cached: this.cached,
        bytes: this.bytes,
        long_tasks_ms: Math.round(this.longTasksMs),
        ...(this.start === 0 ? this.paints() : {}),
      },
    });
    if (!settled) return;
    for (const load of onceReady) load();
    onceReady.clear();
  }
}
